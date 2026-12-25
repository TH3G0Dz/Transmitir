# Transmissão e desempenho

## Duração da transmissão

Não há limite de minutos para uma transmissão ativa. O app solicita ao Windows que evite a suspensão automática enquanto transmite. A suspensão manual, desligamento, fechamento da fonte e falhas de rede ainda podem interromper o vídeo.

O canal de sinalização serve para negociar conexões. Se ele cair, quem já está conectado continua pelo WebRTC enquanto a conexão de mídia funcionar. O transmissor tenta voltar ao mesmo canal automaticamente. Novas entradas dependem da disponibilidade do player e do serviço de sinalização, sujeitos às cotas da hospedagem gratuita. Redes que impedem conexões diretas podem exigir TURN.

## Jogos com NVIDIA Frame Generation

Selecione **Vídeo ou jogo** e escolha o perfil antes de iniciar. Os perfis de 1080p a 120 ou 180 FPS solicitam até 24 ou 36 Mbps por espectador. A taxa escolhida é um teto. Se a fonte rejeitar um ajuste acima de 60 FPS durante a transmissão, o app tenta 1080p a 60 FPS na mesma fonte.

Ative o recurso no jogo compatível e escolha **Tela inteira** para capturar o monitor. Tudo que estiver visível nele pode ser transmitido. A captura inclui apenas quadros disponibilizados pelo Windows e não executa o DLSS. Tela inteira continua sem áudio de aplicativo. Para áudio por processo, escolha a janela. O jogo, o driver, a taxa do monitor, a codificação e a rede limitam o FPS recebido.

### Conferir o vídeo recebido

No Windows, ao escolher **Tela inteira**, o app identifica o monitor pelo ID do seletor. Para um player com WebCodecs compatível, ele tenta capturar o monitor por DXGI Desktop Duplication, converter para NV12 em D3D11 e codificar em H.264 diretamente com NVENC. O monitor precisa estar ligado à GPU NVIDIA e sem rotação. O app compartilha uma sessão de codificação entre os espectadores compatíveis, com um canal de dados WebRTC por espectador. O upload continua crescendo com o número de espectadores.

O indicador **DXGI + NVENC** só aparece após o player desenhar o primeiro quadro. A prévia local cai para até 8 FPS quando todos usam esse modo. O player mostra a taxa de desenho e o P95 do intervalo entre desenhos. Por exemplo, P95 de 50 ms indica que 95% dos intervalos medidos ficaram em até 50 ms. Essa medida inclui o agendamento do navegador e não mede a atualização física da tela.

Se o monitor não for compatível, o processo falhar, a fila de envio exceder 512 KiB ou o player parar de desenhar, o app usa a trilha de vídeo WebRTC padrão. Janelas e players antigos usam essa trilha desde o início. O modo nativo não captura o ponteiro separado do Windows. Alterar a configuração dos monitores encerra a captura dedicada até nova seleção.

Para compilar, execute `scripts\build-video.cmd` com Visual Studio C++ e Windows SDK ou com Zig 0.14.1 extraído na pasta `.runtime`. O executável local fica em `vendor/dxgi-nvenc.exe`. O módulo usa o cabeçalho NVENC 13 e carrega a biblioteca do driver do Windows.

Com um espectador conectado, o estúdio mostra as taxas de captura, codificação e recepção. O player atualizado também mostra a decodificação. As medições usam intervalos independentes de cerca de dois segundos. Com vários espectadores, os valores mostram o intervalo entre o menor e o maior resultado disponível. Um traço indica ausência de amostra. A recepção depende do player atualizado. Versões anteriores continuam reproduzindo sem enviar essa métrica.

Para avaliar o DLSS, repita o mesmo movimento de câmera com o recurso desligado e ligado. Compare os quadros do espectador com uma referência da saída do jogo que identifique os quadros gerados. O FPS e o nome do codificador não identificam a origem dos quadros.

### Navegador com aceleração de hardware

Mantenha a aceleração ligada e selecione a janela do navegador. O app usa o capturador nativo do Chromium no Windows com transferência de quadros pela memória do sistema. A GPU ainda pode renderizar a página e codificar o vídeo. A captura não muda automaticamente de janela para monitor. Conteúdo protegido pode aparecer em preto.

Para testar localmente no Windows com Chrome e NVIDIA instalados, execute `node node_modules/electron/cli.js scripts/check-video.cjs`. O teste abre uma janela WebGL temporária, captura apenas essa janela e verifica a faixa vermelha em movimento no player local. Compara os três perfis e consulta as sessões de codificação da GPU. Não executa DLSS.

## Qualidade, áudio e fontes

- O painel oferece perfis de 720p, 1080p e 1440p. Os valores de Mbps são limites máximos; o dispositivo e a conexão determinam o valor real.
- O modo de jogos prioriza FPS e o de texto prioriza resolução. Uma conexão com pouco upload ainda pode reduzir a qualidade.
- Em P2P, o perfil padrão pode usar até 12 Mbps de upload por espectador. Dez espectadores podem exigir aproximadamente 120 Mbps de upload, além da sobrecarga da rede.
- O áudio começa desmarcado. Marque **Compartilhar áudio** antes de iniciar ou mudar a fonte. O monitor mostra se há uma faixa de áudio.
- No app Windows, escolher uma janela compartilha o som do processo que a possui e dos seus filhos. Outras janelas ou guias do mesmo aplicativo podem ser ouvidas. Essa captura requer suporte ao loopback por processo (build 20348 ou posterior). A tela inteira e as fontes sem suporte são transmitidas sem áudio.
- Para isolar uma única guia, abra o estúdio no navegador, escolha a guia e habilite o áudio no seletor. Janelas e telas inteiras escolhidas pelo navegador ficam sem áudio.
- **Mudar fonte** substitui a fonte nas conexões atuais. A mudança não cria outra sala nem troca o link.

## Segurança e privacidade

- O aplicativo só captura a tela depois da escolha explícita do transmissor.
- O link do espectador funciona como credencial: qualquer pessoa que o receber poderá tentar entrar enquanto a sala estiver ativa. Compartilhe-o apenas com quem você deseja convidar.
- A configuração STUN/TURN é entregue somente após autenticação com o token da sala; respostas com credenciais TURN não são armazenadas em cache.
- O app não grava a mídia. O servidor mantém salas e credenciais apenas em memória.
- WebRTC normalmente cifra a mídia durante o transporte. Isso não impede que um espectador grave ou filme a tela por outros meios.
- Não publique o arquivo `.env` nem compartilhe segredos TURN. O `.gitignore` exclui `.env` do repositório.
