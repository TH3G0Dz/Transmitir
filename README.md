# TH Transmissões

Compartilhe uma tela ou janela do Windows com até 10 espectadores. Quem assiste abre o convite no navegador, sem instalar o aplicativo nem criar conta.

**[Baixar TH Transmissões 1.0.9 para Windows x64](https://github.com/TH3G0Dz/Transmitir/releases/download/v1.0.9/TH-Transmissoes-Setup-1.0.9.exe)** · [Notas da versão](docs/releases/1.0.9.md) · [Todas as versões](https://github.com/TH3G0Dz/Transmitir/releases)

O instalador não tem assinatura digital. Confira o [SHA-256](docs/releases/1.0.9.md#verificar-o-instalador) antes de executar.

## Começar uma transmissão

1. Instale o aplicativo e abra **TH Transmissões**.
2. Selecione a qualidade do vídeo. Para compartilhar som, marque **Compartilhar áudio** antes de escolher a fonte.
3. Clique em **Iniciar transmissão** e selecione a janela ou o monitor.
4. Clique em **Copiar** e envie o convite completo, inclusive o trecho depois de `#`. Quem recebe o link pode entrar enquanto a sala estiver ativa.
5. Use **Mudar fonte** para trocar a imagem sem mudar o convite. Clique em **Encerrar transmissão** para fechar a sala.

**Fechar a janela durante a transmissão mantém o aplicativo ativo na bandeja.** Clique no ícone para reabrir o estúdio. Para sair completamente, use **Sair** no menu da bandeja.

## Escolher a fonte

| Objetivo | Fonte | Áudio |
|---|---|---|
| Mostrar um jogo com captura dedicada em uma GPU NVIDIA compatível | Tela inteira | Sem áudio do aplicativo |
| Compartilhar um programa ou navegador com som | Janela | Inclui o processo e seus filhos, possivelmente outras guias ou janelas |
| Compartilhar uma única guia com som | Guia no estúdio web | Autorize o áudio no seletor do navegador |

A captura de áudio por processo requer Windows com build 20348 ou posterior. O monitor inteiro mostra tudo o que aparecer nele, inclusive notificações. Mantenha a aceleração de hardware do navegador ligada. Conteúdo protegido pode aparecer em preto.

## O que mudou na 1.0.9

- Estúdio escuro com prévia maior, ações fixas e convite no painel lateral.
- Captura do monitor por DXGI e codificação H.264 por NVENC. O app mantém o vídeo WebRTC padrão para janelas e clientes incompatíveis.
- Player com métricas de recepção e decodificação. No modo dedicado, veja também a taxa de desenho e o intervalo entre quadros.
- Perfis de até 180 FPS em 1080p. O resultado depende da fonte, GPU, rede e tela do espectador.

O indicador **DXGI + NVENC** aparece quando o player confirma o primeiro quadro desenhado. Ele identifica o caminho de vídeo. A presença de quadros gerados por DLSS continua sem confirmação.

## Assistir e resolver problemas

Abra o convite no navegador e clique em **Ativar som** se houver áudio. O [player público](https://th-transmissoes.earlycurl4.chatgpt.site) precisa do link completo para identificar a sala.

### Tela cheia no celular

Toque em **Tela cheia** abaixo do vídeo. Os botões do TH saem da tela para deixar as legendas visíveis. A imagem mantém a proporção original com o celular na vertical ou na horizontal. Podem aparecer faixas pretas nas bordas.

Para voltar à visualização normal, toque na imagem. Se o iPhone abrir o player nativo, use o controle de saída do iOS. Para ajustar o som da transmissão, volte aos botões abaixo do vídeo.

Se o convite já estava aberto antes da correção, recarregue a página. Não é preciso reinstalar o aplicativo.

### Problemas comuns

| Sintoma | O que verificar |
|---|---|
| Link incompleto | Copie o convite novamente. Cada nova transmissão cria outro link. |
| Janela ausente | Restaure a janela minimizada e clique em **Atualizar**. |
| Sem áudio | Marque a opção de áudio e selecione novamente a janela ou guia. |
| Vídeo travando | Comece em 720p60 e compare captura, envio e recepção. Cada espectador consome upload adicional. |
| Falha apenas em outra rede | Confira firewall e conectividade WebRTC. Redes restritivas podem precisar de TURN. |

## Documentação

- [Transmissão, qualidade, som e privacidade](docs/TRANSMISSAO.md)
- [Medições e limites dos testes](docs/medicoes/README.md)
- [Instalação para desenvolvimento e geração do instalador](docs/DESENVOLVIMENTO.md)
- [Arquitetura e mapa do projeto](docs/ARQUITETURA.md)
- [Configuração e proxy próprio](docs/CONFIGURACAO.md) · [Servidor com Docker, Caddy e coturn](docs/DEPLOY-PUBLICO.md)
- [Histórico de versões](CHANGELOG.md) · [Processo de release](docs/releases/README.md)

## Licença

Código próprio sob a [licença MIT](LICENSE). Veja os [avisos de terceiros](licenses), a [licença da fonte Public Sans](public/css/OFL.txt) e os arquivos de licença distribuídos com Electron e Chromium.
