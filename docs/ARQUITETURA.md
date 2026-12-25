# Arquitetura

## Como a transmissão funciona

No modo padrão o transmissor cria uma identidade temporária por sessão. O link inclui o identificador da sala e a chave pública do transmissor no fragmento. Cada espectador negocia uma chave própria via ECDH P-256. A sinalização usa AES-GCM e o serviço Realtime recebe mensagens cifradas. A mídia segue pelo WebRTC. Cada espectador recebe uma cópia do fluxo.

A configuração pública fica em `public/js/webrtc/service.js`. Publique somente a página de espectador como `index.html`, o CSS, `js/viewer.js` e seus módulos importados. Nunca inclua chaves administrativas. O servidor web independente mantém as salas em memória e usa as rotas de sinalização locais.

## Mapa do repositório

| Pasta | Responsabilidade |
|---|---|
| `desktop/` | Aplicativo Electron, bandeja, seletor de fonte e comunicação com os capturadores |
| `desktop/native/` | Código C++ de áudio por processo e captura de monitor |
| `public/` | Páginas do estúdio e do espectador, estilos e recursos estáticos |
| `public/js/webrtc/` | Sinalização, pares WebRTC, qualidade, canal dedicado e estatísticas |
| `server/` | Servidor HTTP, salas e sinalização WebSocket para operação independente |
| `scripts/` | Preparação dos recursos, compilação e diagnóstico |
| `test/` | Testes de desktop, servidor e WebRTC em subpastas próprias |
| `vendor/nvcodec/` | Cabeçalho de compilação da API NVENC |
| `licenses/` | Avisos de componentes de terceiros |
| `docs/` | Guias, medições, releases e histórico |

## Caminho do vídeo

Ao compartilhar o monitor, o capturador nativo pode ler a saída por DXGI e codificar em H.264 por NVENC. O módulo `direct-host.js` envia os dados pelo WebRTC. O módulo `direct-viewer.js` decodifica e desenha os quadros no player. A confirmação do primeiro desenho ativa o indicador do modo dedicado. Há retorno ao vídeo convencional em caso de falha.

O [plano inicial](historico/FASE-1-ARQUITETURA.md) registra a primeira etapa do projeto. Para executar a versão atual, consulte o [guia de desenvolvimento](DESENVOLVIMENTO.md).
