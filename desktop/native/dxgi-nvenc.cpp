#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <d3d11.h>
#include <dxgi1_2.h>
#include <stdio.h>
#include <stdlib.h>
#include <fcntl.h>
#include <io.h>
#include "nvEncodeAPI.h"

#define CHECK(expr) do { auto rc = (expr); if (rc != 0) { fprintf(stderr, "%d: %s = %08x\n", __LINE__, #expr, (unsigned)rc); return 1; } } while (0)

// One child per monitor grant. Only compressed Annex B frames leave the GPU.
int main(int argc, char **argv) {
  if (argc != 7) return 1;
  SetProcessDPIAware();
  POINT pt = {atoi(argv[1]), atoi(argv[2])};
  HMONITOR target = MonitorFromPoint(pt, MONITOR_DEFAULTTONULL);
  UINT w = atoi(argv[3]), h = atoi(argv[4]), fps = atoi(argv[5]), bitrate = atoi(argv[6]);
  if (!target || !w || !h || !fps || fps > 240 || !bitrate) return 1;
  IDXGIFactory1 *factory = nullptr;
  CHECK(CreateDXGIFactory1(__uuidof(IDXGIFactory1), (void**)&factory));
  IDXGIAdapter1 *adapter = nullptr;
  IDXGIOutput1 *output = nullptr;
  DXGI_OUTPUT_DESC desc = {};
  for (UINT a = 0; !output; ++a) {
    CHECK(factory->EnumAdapters1(a, &adapter));
    IDXGIOutput *candidate;
    for (UINT i = 0; adapter->EnumOutputs(i, &candidate) == S_OK; ++i) {
      CHECK(candidate->GetDesc(&desc));
      if (desc.AttachedToDesktop && desc.Monitor == target) {
        CHECK(candidate->QueryInterface(__uuidof(IDXGIOutput1), (void**)&output));
        candidate->Release();
        break;
      }
      candidate->Release();
    }
    if (!output) adapter->Release();
  }
  if (desc.Rotation != DXGI_MODE_ROTATION_IDENTITY) return 1;
  const RECT bounds = desc.DesktopCoordinates;
  UINT sw = bounds.right - bounds.left, sh = bounds.bottom - bounds.top;
  if (w > sw) w = sw;
  if (h > sh) h = sh;
  if (w * sh > h * sw) w = h * sw / sh;
  else h = w * sh / sw;
  w &= ~1u; h &= ~1u;
  ID3D11Device *device;
  ID3D11DeviceContext *ctx;
  CHECK(D3D11CreateDevice(adapter, D3D_DRIVER_TYPE_UNKNOWN, nullptr, D3D11_CREATE_DEVICE_VIDEO_SUPPORT,
        nullptr, 0, D3D11_SDK_VERSION, &device, nullptr, &ctx));
  IDXGIOutputDuplication *dup;
  CHECK(output->DuplicateOutput(device, &dup));
  ID3D11VideoDevice *vd;
  ID3D11VideoContext *vc;
  CHECK(device->QueryInterface(__uuidof(ID3D11VideoDevice), (void**)&vd));
  CHECK(ctx->QueryInterface(__uuidof(ID3D11VideoContext), (void**)&vc));
  D3D11_VIDEO_PROCESSOR_CONTENT_DESC content = {};
  content.InputFrameFormat = D3D11_VIDEO_FRAME_FORMAT_PROGRESSIVE;
  content.InputFrameRate = content.OutputFrameRate = {fps, 1};
  content.InputWidth = sw; content.InputHeight = sh;
  content.OutputWidth = w; content.OutputHeight = h;
  content.Usage = D3D11_VIDEO_USAGE_PLAYBACK_NORMAL;
  ID3D11VideoProcessorEnumerator *enumerator;
  ID3D11VideoProcessor *processor;
  CHECK(vd->CreateVideoProcessorEnumerator(&content, &enumerator));
  CHECK(vd->CreateVideoProcessor(enumerator, 0, &processor));
  vc->VideoProcessorSetStreamAutoProcessingMode(processor, 0, FALSE);
  vc->VideoProcessorSetStreamFrameFormat(processor, 0, D3D11_VIDEO_FRAME_FORMAT_PROGRESSIVE);
  D3D11_TEXTURE2D_DESC tex = {};
  tex.Width = w; tex.Height = h; tex.MipLevels = tex.ArraySize = tex.SampleDesc.Count = 1;
  tex.Format = DXGI_FORMAT_NV12;
  tex.BindFlags = D3D11_BIND_RENDER_TARGET;
  ID3D11Texture2D *surface;
  CHECK(device->CreateTexture2D(&tex, nullptr, &surface));
  D3D11_VIDEO_PROCESSOR_OUTPUT_VIEW_DESC ov = {};
  ov.ViewDimension = D3D11_VPOV_DIMENSION_TEXTURE2D;
  ID3D11VideoProcessorOutputView *dest;
  CHECK(vd->CreateVideoProcessorOutputView(surface, enumerator, &ov, &dest));
  D3D11_VIDEO_PROCESSOR_INPUT_VIEW_DESC iv = {};
  iv.ViewDimension = D3D11_VPIV_DIMENSION_TEXTURE2D;

  HMODULE dll = LoadLibraryExW(L"nvEncodeAPI64.dll", nullptr, LOAD_LIBRARY_SEARCH_SYSTEM32);
  if (!dll) return 1;
  auto create = (decltype(&NvEncodeAPICreateInstance))GetProcAddress(dll, "NvEncodeAPICreateInstance");
  if (!create) return 1;
  NV_ENCODE_API_FUNCTION_LIST nv = {NV_ENCODE_API_FUNCTION_LIST_VER};
  CHECK(create(&nv));
  NV_ENC_OPEN_ENCODE_SESSION_EX_PARAMS open = {NV_ENC_OPEN_ENCODE_SESSION_EX_PARAMS_VER};
  open.deviceType = NV_ENC_DEVICE_TYPE_DIRECTX;
  open.device = device; open.apiVersion = NVENCAPI_VERSION;
  void *enc = nullptr;
  CHECK(nv.nvEncOpenEncodeSessionEx(&open, &enc));
  NV_ENC_INITIALIZE_PARAMS init = {NV_ENC_INITIALIZE_PARAMS_VER};
  init.encodeGUID = NV_ENC_CODEC_H264_GUID;
  init.presetGUID = NV_ENC_PRESET_P2_GUID;
  init.tuningInfo = NV_ENC_TUNING_INFO_ULTRA_LOW_LATENCY;
  init.encodeWidth = init.darWidth = w; init.encodeHeight = init.darHeight = h;
  init.frameRateNum = fps; init.frameRateDen = 1; init.enablePTD = 1;
  NV_ENC_PRESET_CONFIG preset = {NV_ENC_PRESET_CONFIG_VER};
  preset.presetCfg.version = NV_ENC_CONFIG_VER;
  CHECK(nv.nvEncGetEncodePresetConfigEx(enc, init.encodeGUID, init.presetGUID, init.tuningInfo, &preset));
  auto &cfg = preset.presetCfg;
  init.encodeConfig = &cfg;
  cfg.profileGUID = NV_ENC_H264_PROFILE_HIGH_GUID;
  cfg.frameIntervalP = 1;
  cfg.gopLength = NVENC_INFINITE_GOPLENGTH;
  cfg.encodeCodecConfig.h264Config.maxNumRefFrames = 1;
  cfg.encodeCodecConfig.h264Config.h264VUIParameters.bitstreamRestrictionFlag = 1;
  cfg.encodeCodecConfig.h264Config.repeatSPSPPS = 1;
  cfg.encodeCodecConfig.h264Config.idrPeriod = cfg.gopLength;
  cfg.rcParams.rateControlMode = NV_ENC_PARAMS_RC_CBR;
  cfg.rcParams.averageBitRate = cfg.rcParams.maxBitRate = bitrate;
  cfg.rcParams.vbvBufferSize = bitrate / 12;
  cfg.rcParams.vbvInitialDelay = cfg.rcParams.vbvBufferSize;
  cfg.rcParams.enableLookahead = 0;
  cfg.rcParams.zeroReorderDelay = 1;
  CHECK(nv.nvEncInitializeEncoder(enc, &init));
  NV_ENC_REGISTER_RESOURCE reg = {NV_ENC_REGISTER_RESOURCE_VER};
  reg.resourceType = NV_ENC_INPUT_RESOURCE_TYPE_DIRECTX;
  reg.resourceToRegister = surface; reg.width = w; reg.height = h;
  reg.bufferFormat = NV_ENC_BUFFER_FORMAT_NV12;
  CHECK(nv.nvEncRegisterResource(enc, &reg));
  NV_ENC_CREATE_BITSTREAM_BUFFER buf = {NV_ENC_CREATE_BITSTREAM_BUFFER_VER};
  CHECK(nv.nvEncCreateBitstreamBuffer(enc, &buf));
  _setmode(_fileno(stdout), _O_BINARY);
  LARGE_INTEGER freq, start, now;
  QueryPerformanceFrequency(&freq);
  QueryPerformanceCounter(&start);
  LONGLONG last = 0;
  HANDLE control = GetStdHandle(STD_INPUT_HANDLE);
  for (UINT frame = 0;;) {
    DWORD waiting = 0;
    if (!PeekNamedPipe(control, nullptr, 0, nullptr, &waiting, nullptr)) break;
    DXGI_OUTDUPL_FRAME_INFO info = {};
    IDXGIResource *resource = nullptr;
    HRESULT hr = dup->AcquireNextFrame(250, &info, &resource);
    if (hr == DXGI_ERROR_WAIT_TIMEOUT) continue;
    CHECK(hr);
    QueryPerformanceCounter(&now);
    const LONGLONG t = (now.QuadPart - start.QuadPart) * 1000000 / freq.QuadPart;
    if (frame && (!info.LastPresentTime.QuadPart || t - last < 950000 / fps)) {
      resource->Release(); dup->ReleaseFrame(); continue;
    }
    ID3D11Texture2D *input;
    CHECK(resource->QueryInterface(__uuidof(ID3D11Texture2D), (void**)&input));
    ID3D11VideoProcessorInputView *src;
    CHECK(vd->CreateVideoProcessorInputView(input, enumerator, &iv, &src));
    D3D11_VIDEO_PROCESSOR_STREAM stream = {};
    stream.Enable = TRUE; stream.pInputSurface = src;
    CHECK(vc->VideoProcessorBlt(processor, dest, frame, 1, &stream));
    src->Release(); input->Release(); resource->Release();
    CHECK(dup->ReleaseFrame());
    NV_ENC_MAP_INPUT_RESOURCE map = {NV_ENC_MAP_INPUT_RESOURCE_VER};
    map.registeredResource = reg.registeredResource;
    CHECK(nv.nvEncMapInputResource(enc, &map));
    NV_ENC_PIC_PARAMS pic = {NV_ENC_PIC_PARAMS_VER};
    pic.inputBuffer = map.mappedResource; pic.bufferFmt = map.mappedBufferFmt;
    pic.inputWidth = w; pic.inputHeight = h; pic.frameIdx = frame++;
    pic.pictureStruct = NV_ENC_PIC_STRUCT_FRAME;
    pic.inputTimeStamp = t; pic.outputBitstream = buf.bitstreamBuffer;
    // The ordered channel needs an IDR only at startup and for new viewers.
    if (!last || waiting) {
      char requests[256];
      DWORD read;
      if (waiting && !ReadFile(control, requests, sizeof(requests), &read, nullptr)) break;
      pic.encodePicFlags = NV_ENC_PIC_FLAG_FORCEIDR | NV_ENC_PIC_FLAG_OUTPUT_SPSPPS;
    }
    last = t;
    CHECK(nv.nvEncEncodePicture(enc, &pic));
    NV_ENC_LOCK_BITSTREAM bits = {NV_ENC_LOCK_BITSTREAM_VER};
    bits.outputBitstream = buf.bitstreamBuffer;
    CHECK(nv.nvEncLockBitstream(enc, &bits));
    uint32_t header[] = {bits.bitstreamSizeInBytes, bits.pictureType == NV_ENC_PIC_TYPE_IDR,
      (uint32_t)t, (uint32_t)(t >> 32), w, h};
    if (fwrite(header, sizeof(header), 1, stdout) != 1 ||
        fwrite(bits.bitstreamBufferPtr, bits.bitstreamSizeInBytes, 1, stdout) != 1 || fflush(stdout)) break;
    CHECK(nv.nvEncUnlockBitstream(enc, buf.bitstreamBuffer));
    CHECK(nv.nvEncUnmapInputResource(enc, map.mappedResource));
  }
  nv.nvEncDestroyBitstreamBuffer(enc, buf.bitstreamBuffer);
  nv.nvEncUnregisterResource(enc, reg.registeredResource);
  nv.nvEncDestroyEncoder(enc);
  return 0;
}
