# TH Transmissões 1.0.8 — teste entre redes

Transmissor em Windows com Ethernet. Espectadores em dois navegadores Chrome no mesmo executor Ubuntu do GitHub Actions, em outra rede. Player público do TH, mídia WebRTC, fonte sintética com relógio e tom de 440 Hz. O transmissor registrou 1280 × 720, com teto de 30 FPS. Sem jogo ou DLSS.

[Execução remota](https://github.com/TH3G0Dz/Transmitir/actions/runs/49955502197/attempts/2) · [Medições brutas em UTC](medicoes.jsonl)

## Resultados

A primeira tentativa recebeu o convite, mas falhou ao negociar a mídia em 95 segundos. A segunda usou outro executor e três endereços STUN. A causa exata da diferença não foi isolada. Os mesmos endereços foram incorporados ao instalador final.

Em 17/12/2026 UTC, de 02h05min54s a 03h06min03s, o primeiro espectador recebeu mídia durante 3.609 segundos. O segundo entrou com o mesmo convite após 1.808 segundos. O Chrome registrou apenas os estados de conexão inicial e conexão estabelecida, sem quedas.

| Medição | Primeiro | Segundo |
|---|---:|---:|
| Tempo observado | 1h00min09s | 30min01s |
| Quadros decodificados | 67.441 | 33.438 |
| Pacotes de áudio recebidos | 180.462 | 90.077 |
| Congelamentos registrados pelo Chrome | 1.739 | 867 |
| Tempo acumulado de congelamento | 499,573 s | 248,280 s |

O teste verificou o avanço dos quadros a cada 5 segundos e registrou contadores a cada minuto. Nenhum intervalo completo ficou sem avanço. As pausas menores somaram cerca de 14% do tempo para ambos. Os dados não isolam a contribuição da fonte, do codificador, da rede ou do navegador remoto.

## Limite de espectadores

Em teste separado, 10 janelas locais receberam áudio e vídeo. O 11º acesso foi recusado. Após fechar uma janela, o mesmo candidato conseguiu entrar. A capacidade de 10 espectadores em redes externas não foi medida.
