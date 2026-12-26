# Histórico de versões públicas

## Player público · Correção após a 1.0.9

- Os controles ficam abaixo da imagem e saem da tela durante a reprodução em tela cheia. O player respeita a área segura do celular para evitar que a barra de gestos cubra as legendas.
- A correção está disponível nos convites existentes. O instalador e a tag `v1.0.9` permanecem inalterados.

## [1.0.9](https://github.com/TH3G0Dz/Transmitir/releases/tag/v1.0.9)

Esta publicação reúne as mudanças desde a 1.0.3. As versões intermediárias foram usadas no desenvolvimento.

- O convite abre o player público. A sinalização padrão usa Supabase Realtime e dispensa o túnel temporário.
- O estúdio ganhou prévia maior, controles fixos, configurações recolhíveis e troca de fonte com o mesmo convite.
- A captura de monitor em hardware compatível usa DXGI e NVENC. O vídeo WebRTC convencional continua disponível para janelas e como alternativa automática.
- O espectador pode consultar as taxas de recepção, decodificação e desenho. O estúdio limpa os contadores quando a sala fica vazia.
- Novos perfis de 1080p permitem selecionar limites de 120 e 180 FPS.

[Notas e verificação do instalador](docs/releases/1.0.9.md) · [Resultados dos testes](docs/medicoes/README.md)

## [1.0.3](https://github.com/TH3G0Dz/Transmitir/releases/tag/v1.0.3) · 28/11/2026

- Interface renovada e áudio opcional por processo ao compartilhar uma janela.
- Áudio desligado por padrão. O monitor inteiro transmite apenas vídeo.

## [1.0.2](https://github.com/TH3G0Dz/Transmitir/releases/tag/v1.0.2) · 11/11/2026

- Aplicativo para Windows com seletor de fonte, operação pela bandeja e Quick Tunnel.
- Reconexão do transmissor, renovação de salas e validação da sinalização.
