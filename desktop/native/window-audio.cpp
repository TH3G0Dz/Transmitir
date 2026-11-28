#include <windows.h>
#include <mmdeviceapi.h>
#include <audioclient.h>
#include <audioclientactivationparams.h>
#include <wrl.h>
#include <cstdio>
#include <vector>

using namespace Microsoft::WRL;

class Activation final : public RuntimeClass<RuntimeClassFlags<ClassicCom>,
    IActivateAudioInterfaceCompletionHandler, FtmBase> {
public:
    HANDLE ready = CreateEvent(nullptr, FALSE, FALSE, nullptr);
    HRESULT result = E_FAIL;
    ComPtr<IAudioClient> client;
    ~Activation() { CloseHandle(ready); }

    HRESULT STDMETHODCALLTYPE ActivateCompleted(IActivateAudioInterfaceAsyncOperation* op) override {
        HRESULT activationResult = E_FAIL;
        ComPtr<IUnknown> object;
        result = op->GetActivateResult(&activationResult, &object);
        if (SUCCEEDED(result)) result = activationResult;
        if (SUCCEEDED(result)) result = object.As(&client);
        SetEvent(ready);
        return S_OK;
    }
};

// stdout carries only stereo 48 kHz signed 16-bit PCM. No output device is ever opened.
int wmain(int argc, wchar_t** argv) {
    if (argc != 2 || FAILED(CoInitializeEx(nullptr, COINIT_MULTITHREADED))) return 1;
    const auto window = reinterpret_cast<HWND>(_wcstoui64(argv[1], nullptr, 10));
    DWORD pid = 0;
    if (!window || !GetWindowThreadProcessId(window, &pid) || !pid) return 2;
    HANDLE process = OpenProcess(SYNCHRONIZE, FALSE, pid);
    if (!process) return 2;
    AUDIOCLIENT_ACTIVATION_PARAMS target{};
    target.ActivationType = AUDIOCLIENT_ACTIVATION_TYPE_PROCESS_LOOPBACK;
    target.ProcessLoopbackParams = {pid, PROCESS_LOOPBACK_MODE_INCLUDE_TARGET_PROCESS_TREE};
    PROPVARIANT params{};
    params.vt = VT_BLOB;
    params.blob = {sizeof(target), reinterpret_cast<BYTE*>(&target)};
    auto activation = Make<Activation>();
    ComPtr<IActivateAudioInterfaceAsyncOperation> operation;
    if (!activation || !activation->ready || FAILED(ActivateAudioInterfaceAsync(
        VIRTUAL_AUDIO_DEVICE_PROCESS_LOOPBACK, __uuidof(IAudioClient), &params, activation.Get(), &operation))) return 3;
    if (WaitForSingleObject(activation->ready, 5000) != WAIT_OBJECT_0 || FAILED(activation->result)) return 3;

    auto client = activation->client;
    WAVEFORMATEX format{WAVE_FORMAT_PCM, 2, 48000, 192000, 4, 16, 0};
    DWORD flags = AUDCLNT_STREAMFLAGS_LOOPBACK | AUDCLNT_STREAMFLAGS_EVENTCALLBACK | AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM;
    if (FAILED(client->Initialize(AUDCLNT_SHAREMODE_SHARED, flags, 0, 0, &format, nullptr))) return 4;
    ComPtr<IAudioCaptureClient> capture;
    HANDLE samples = CreateEvent(nullptr, FALSE, FALSE, nullptr);
    if (!samples || FAILED(client->GetService(IID_PPV_ARGS(&capture))) ||
        FAILED(client->SetEventHandle(samples)) || FAILED(client->Start())) return 4;
    fputs("READY\n", stderr);
    fflush(stderr);
    std::vector<BYTE> silence;
    HANDLE handles[] = {process, samples};
    for (;;) {
        DWORD event = WaitForMultipleObjects(2, handles, FALSE, 200);
        DWORD owner = 0;
        if (event == WAIT_OBJECT_0 || !GetWindowThreadProcessId(window, &owner) || owner != pid) break;
        // Electron owns the other end. Also exit after a parent crash during silence.
        if (!PeekNamedPipe(GetStdHandle(STD_INPUT_HANDLE), nullptr, 0, nullptr, nullptr, nullptr)) break;
        if (event == WAIT_TIMEOUT) continue;
        if (event != WAIT_OBJECT_0 + 1) return 5;
        for (;;) {
            BYTE* data = nullptr;
            UINT32 frames = 0;
            DWORD packetFlags = 0;
            HRESULT hr = capture->GetBuffer(&data, &frames, &packetFlags, nullptr, nullptr);
            if (hr == AUDCLNT_S_BUFFER_EMPTY) break;
            if (FAILED(hr)) return 5;
            const DWORD size = frames * format.nBlockAlign;
            if (packetFlags & AUDCLNT_BUFFERFLAGS_SILENT) {
                silence.resize(size, 0);
                data = silence.data();
            }
            DWORD written = 0;
            if (!WriteFile(GetStdHandle(STD_OUTPUT_HANDLE), data, size, &written, nullptr) || written != size) return 5;
            if (FAILED(capture->ReleaseBuffer(frames))) return 5;
        }
    }
    client->Stop();
    CloseHandle(samples);
    CloseHandle(process);
    return 0;
}
