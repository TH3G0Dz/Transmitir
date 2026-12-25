# Medições de transmissão

## 1.0.9 · Monitor com DXGI e NVENC

O transmissor e o player rodaram no mesmo computador com RTX 5060. A tela de origem operava em 1440p a 180 Hz e a do espectador a 60 Hz. O perfil selecionado foi 1080p60.

Nas [seis amostras](dxgi-1.0.9.csv), o player desenhou de 25 a 28 quadros por segundo. Nas últimas quatro, recebeu, decodificou e desenhou 27 FPS. O percentil 95 do intervalo de desenho variou de 45 a 48 ms nessas quatro amostras.

O teste confirmou vídeo pelo canal dedicado. Ficou abaixo dos 60 FPS selecionados. Os contadores não identificam quais quadros vieram do jogo ou da geração de quadros. A opção Auto 2× não confirmou DLSS.

## 1.0.8 · Transmissão entre redes

O [relatório](1.0.8/teste.md) e os [contadores em UTC](1.0.8/medicoes.jsonl) documentam uma fonte sintética com áudio e dois espectadores remotos. Houve congelamentos mesmo com a conexão ativa. Esse cenário não mede o desempenho do capturador da 1.0.9.
