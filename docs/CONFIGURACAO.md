# Configuração do servidor e modos alternativos

O aplicativo instalado usa o player público por padrão. Estas opções atendem a quem administra um servidor ou proxy próprio.

## Túnel temporário no Windows

Somente se precisar do comportamento legado, defina `TH_TEMPORARY_TUNNEL=true`. Nesse modo o provedor pode alterar o convite. A configuração de proxy próprio abaixo também desativa o player fixo do TH.

## Endereço HTTPS próprio no Windows

Se já tiver um proxy reverso com certificado válido, configure-o para encaminhar HTTPS e WebSocket (inclusive /signal) para http://127.0.0.1:18364 no computador transmissor. Preserve o cabeçalho Host público, repasse X-Forwarded-For e desative o cache de /api/health. Use apenas um proxy sob seu controle. O domínio precisa estar acessível também no computador transmissor.

Feche o aplicativo pela bandeja e execute no PowerShell, ajustando o domínio e o caminho da instalação.

```powershell
$env:TH_PROXY_ORIGIN = "https://tv.exemplo.com"
$env:TH_PROXY_PORT = "18364"
& "$env:LOCALAPPDATA\Programs\webshare\TH Transmissões.exe"
```

Com essa configuração, o aplicativo dispensa o Quick Tunnel e valida se o domínio responde pela mesma instância do servidor local. A porta deve estar livre. Para voltar ao modo padrão, encerre o aplicativo e abra-o pelo atalho fora dessa sessão do PowerShell.

## Configuração

Copie `.env.example` para `.env`. Variáveis usadas com mais frequência:

| Variável | Para que serve |
|---|---|
| `HOST` e `PORT` | Endereço de escuta e porta do servidor local. O padrão usa `127.0.0.1:3000`. |
| `PUBLIC_ORIGIN` | Origem pública usada nos links. Em produção deve usar HTTPS. |
| `ALLOW_QUICK_TUNNEL` | Permite aceitar o domínio Quick Tunnel encaminhado pelo proxy local. Use `true` apenas ao utilizar esse túnel. |
| `TRUST_PROXY_HOPS` | Quantidade de proxies confiáveis. Para o Quick Tunnel local, use `1`. |
| `ROOM_TTL_SECONDS` | Prazo de inatividade antes de expirar uma sala. Padrão: 12 horas; a sala ativa renova esse prazo. |
| `MAX_VIEWERS` | De 1 a 10 espectadores simultâneos por sala. Padrão de 10. |
| `MAX_ROOMS` | Máximo de salas simultâneas em memória. |
| `MAX_TOTAL_CONNECTIONS` | Limite global de conexões de sinalização simultâneas. Padrão: 1.000. |
| `STUN_URLS` | Servidores STUN usados para procurar um caminho WebRTC direto. |
| `TURN_URLS` e `TURN_SHARED_SECRET` | Serviço TURN e segredo usado para gerar credenciais temporárias, caso seja necessário retransmitir mídia. |
| `TURN_CREDENTIAL_TTL_SECONDS` | Duração das credenciais TURN. Padrão: 12 horas, para permitir sessões longas quando o tráfego usar TURN. |

STUN sozinho não conecta todas as redes. Para redes restritivas, configure TURN. As portas de TURN precisam estar liberadas no servidor e no firewall.

## Publicar em um servidor próprio

Para uma implantação persistente, use um servidor Linux com domínio, HTTPS/WSS e, se necessário, TURN. Este projeto inclui Docker Compose, Caddy e coturn como base. Siga o guia detalhado em [DEPLOY-PUBLICO.md](DEPLOY-PUBLICO.md). Um Quick Tunnel é prático para testar, mas não substitui uma hospedagem permanente.
