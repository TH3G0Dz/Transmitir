# Publicar uma versão

1. Confira a versão em `package.json` e `package-lock.json`. Atualize o [histórico](../../CHANGELOG.md), o [README](../../README.md) e as [notas da versão](1.0.9.md).
2. Siga o [guia de desenvolvimento](../DESENVOLVIMENTO.md). Rode os testes e gere o instalador a partir do código da versão.
3. Se o player mudou, publique `public/viewer.html` como `index.html` com a pasta CSS, fontes, licenças, `js/viewer.js` e as dependências importadas pelo player. Verifique um convite real, a troca de fonte e o encerramento da sala.
4. Confira o tamanho e o SHA-512 do instalador em `release/latest.yml`. Calcule o SHA-256 com `Get-FileHash -Algorithm SHA256` e registre o resultado nas notas.
5. Envie o código para a branch principal. Crie uma release em rascunho no commit revisado com a tag `vX.Y.Z`. Anexe o instalador, o arquivo `.blockmap` correspondente e `latest.yml`.
6. Compare os hashes dos anexos com os arquivos locais, publique a versão estável como mais recente e confira o [link público](https://github.com/TH3G0Dz/Transmitir/releases/latest).

Mantenha os binários em Releases e preserve os links das versões anteriores. Nunca inclua o arquivo `.env` ou arquivos de trabalho de `.runtime/` no pacote público.
