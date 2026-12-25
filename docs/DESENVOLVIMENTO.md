# Desenvolvimento no Windows

Use Node.js 24 com npm e o Visual Studio Build Tools com C++ para desktop e Windows SDK. Para capturar áudio por processo, o Windows precisa da build 20348 ou posterior.

## Preparar e testar

Execute na raiz do repositório em PowerShell.

```powershell
npm.cmd ci
npm.cmd test
npm.cmd run prepare:audio
npm.cmd run prepare:video
npm.cmd run desktop
```

Os testes também rodam com `node --test`. Para investigar uma área, indique um arquivo, por exemplo `node --test test/desktop/direct-video.test.js`. Os testes automatizados não medem a fluidez em uma GPU real.

## Servidor independente

Use `npm.cmd start` para executar o servidor ou `npm.cmd run dev` para reiniciar após alterações. Abra o endereço indicado no terminal. Se precisar personalizar variáveis, copie `.env.example` para `.env` apenas se o arquivo local ainda não existir. Consulte a [configuração](CONFIGURACAO.md).

## Gerar o instalador

`npm.cmd run dist:win` prepara ícone, cloudflared, capturadores nativos e avisos de licença. O electron-builder grava o instalador NSIS x64 em `release/`. A primeira compilação exige internet para baixar dependências e ferramentas.

Siga a [lista de publicação](releases/README.md) antes de distribuir.
