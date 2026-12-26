# Backend Daggo Química (Asaas + WhatsApp Z-API)

Este backend faz o fluxo real de compra:

1. O cliente clica em **Finalizar compra** no site e escolhe **Gerar boleto** ou **Gerar QR Code PIX** → o site chama `POST /api/checkout`.
2. O backend cria o cliente e a **cobrança no Asaas** (boleto ou PIX, sandbox ou produção), usando os preços do catálogo do servidor (`catalog.mjs`).
3. O site mostra o boleto (PDF/linha digitável) ou o QR Code/código copia e cola do PIX e fica **consultando `GET /api/orders/:id` a cada 10 segundos**. Cada consulta confere direto no Asaas se o pagamento já caiu (funciona mesmo que o webhook atrase).
4. Quando o banco confirma o pagamento, o Asaas chama o **webhook** `POST /api/webhook/asaas`.
5. O backend marca o pedido como **pago**, envia:
   - **WhatsApp ao vendedor** (`SELLER_WHATSAPP`) com nome, e-mail, telefone, endereço, cidade, itens, quantidades e total;
   - **WhatsApp de agradecimento ao cliente** (no número do cadastro, com DDI 55);
   - **e-mail de confirmação** ao cliente (se o Resend estiver configurado).
6. Na próxima verificação do site, o pedido aparece como **Pago** e o site mostra a confirmação.

Arquivos:

| Arquivo | Função |
| --- | --- |
| `server.mjs` | Servidor HTTP (também publica o site estático da pasta acima) |
| `asaas.mjs` | Cria cliente, boleto/PIX e busca linha digitável ou QR Code |
| `message.mjs` | Monta as mensagens de WhatsApp (vendedor e cliente) e o e-mail |
| `store.mjs` | Guarda pedidos, vídeos, fotos e clientes em arquivos JSON ou Upstash Redis |
| `catalog.mjs` | Preços e unidades por caixa (iguais aos do site) |
| `test-flow.mjs` | Teste completo com Asaas/Z-API/Resend simulados (`npm test`) |
| `test-server.mjs` | Testa o servidor no ar: páginas, bloqueio de segredos, validações e CORS (`npm run test:server`) |
| `dev-mocks.mjs` | Ambiente local falso para testar o site no navegador sem gastar boleto/mensagem |

## Rodar localmente

```bash
# na pasta backend
npm test                # testa todo o fluxo com serviços simulados
npm run dev             # sobe o backend usando o ../.env (http://localhost:3000)
```

Para testar o site em modo real localmente, suba `npm run dev` e abra `http://localhost:3000/clientes.html`.
Para abrir o **painel administrativo**, use `http://localhost:3000/admin.html` e entre com a senha de `VIDEOS_ADMIN_TOKEN`.
O site detecta o backend sozinho quando é aberto por ele (o preview local em arquivo continua em modo demonstração).
Para testar com os serviços falsos (sem gastar boleto nem mandar WhatsApp de verdade), rode `node dev-mocks.mjs` e abra `http://127.0.0.1:4013/clientes.html`.

## Testes

```bash
npm test                # fluxo completo (checkout, webhook, polling, WhatsApp, idempotência) com serviços simulados
npm run test:server     # servidor no ar: páginas, arquivos bloqueados, validações, CORS
node ../tools/test-whatsapp.mjs 5535999951177   # envio real de WhatsApp pelo .env (opcional)
```

## Variáveis de ambiente

Veja `.env.example` na raiz do projeto. Resumo:

- **Asaas**: `ASAAS_BASE_URL` (`https://api-sandbox.asaas.com/v3` para testes / `https://api.asaas.com/v3` produção), `ASAAS_API_KEY`, `ASAAS_WEBHOOK_TOKEN` (você inventa a senha e cadastra igual no painel do Asaas).
- **Z-API Omni**: `ZAPI_BASE_URL`, `ZAPI_CHANNEL_ID`, `ZAPI_SECRET_KEY`, `SELLER_WHATSAPP`.
- **Painel administrativo (vídeos, fotos e clientes)**: `VIDEOS_ADMIN_TOKEN` é a senha única do painel `admin.html`. Sem ela o servidor recusa salvar vídeos/fotos e listar clientes.
- **Resend (opcional)**: `RESEND_API_KEY`, `EMAIL_FROM`.
- **Upstash Redis (recomendado em produção)**: `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` — sem isso pedidos, vídeos, fotos e clientes ficam em arquivos locais na pasta `backend/data` (em hospedagem free o arquivo pode se perder quando o servidor reinicia). Opcionalmente, defina `ORDERS_FILE`, `VIDEOS_FILE`, `PHOTOS_FILE`, `CUSTOMERS_FILE` para mudar os caminhos dos arquivos, ou `ORDERS_REDIS_KEY`, `VIDEOS_REDIS_KEY`, `PHOTOS_REDIS_KEY`, `CUSTOMERS_REDIS_KEY` para mudar as chaves no Redis.
- `PORT` é definido pela hospedagem.

## Publicar no Render (passo a passo)

1. Crie uma conta em `render.com` e suba este projeto para um repositório no GitHub (ou use o botão **New → Blueprint** e aponte para o repositório; o `render.yaml` já configura tudo).
2. O Render vai pedir os valores secretos (`sync: false`): `ASAAS_API_KEY`, `ASAAS_WEBHOOK_TOKEN`, `ZAPI_SECRET_KEY`, `VIDEOS_ADMIN_TOKEN`, `RESEND_API_KEY`, `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`.
3. Defina um valor para `ASAAS_WEBHOOK_TOKEN` (ex.: uma senha longa qualquer) e cadastre o webhook no painel do Asaas:
   - URL: `https://SEU-SERVICO.onrender.com/api/webhook/asaas`
   - Token/autenticação: o mesmo valor de `ASAAS_WEBHOOK_TOKEN`
   - Eventos: **Pagamento recebido (`PAYMENT_RECEIVED`)** e **Pagamento confirmado (`PAYMENT_CONFIRMED`)**.
4. Verifique `https://SEU-SERVICO.onrender.com/api/health` (deve mostrar `ok: true` e os serviços configurados).
5. Abra o próprio endereço do Render (ex.: `https://SEU-SERVICO.onrender.com/clientes.html`): o site já é servido pelo backend e detecta a API sozinho, sem mexer no `script.js`. Só preencha `API_BASE_URL` no `script.js` se for publicar o site em outro endereço (ex.: GitHub Pages/Netlify).
6. Faça um pedido de teste no sandbox. No sandbox do Asaas dá para **simular o pagamento do boleto** pelo próprio painel — aí o webhook dispara e os WhatsApps chegam.
7. As mídias (vídeos e fotos) aparecem na seção **Mídias** da página inicial em um bloco compacto com as **4 mais recentes** (dividindo o espaço de um vídeo em quatro cartões) e o link **Ver todas as mídias** leva para `midias.html`, que lista todos os vídeos e todas as fotos com título e descrição. No rodapé das páginas também há o link **Painel admin**.
8. Para cadastrar e administrar tudo em um só lugar, abra `https://SEU-SERVICO.onrender.com/admin.html` e entre com `VIDEOS_ADMIN_TOKEN`:
   - **Clientes**: lista completa de quem se cadastrou no site ou comprou, com nome, e-mail, telefone/WhatsApp, CPF/CNPJ completo, endereço, cidade, datas, total pago e histórico detalhado de cada pedido (itens, caixas, valores, status, links de boleto/fatura). A lista só é devolvida pelo backend com o cabeçalho `x-admin-token` correto; o cadastro do site (`cadastro.html`) e o checkout sincronizam os dados automaticamente com o backend. Senhas de login dos clientes continuam só no navegador e nunca são enviadas nem guardadas no servidor.
   - **Vídeos**: adicione, edite ou remova os vídeos, com **título** (até 120 caracteres) e **descrição** (até 300 caracteres) opcionais. São aceitos links `youtube.com/watch?v=...`, `youtu.be/...`, `youtube.com/shorts/...`, `live`, `embed` (inclusive o código `<iframe>` do YouTube), Vimeo e arquivos diretos `.mp4`. Os vídeos mais recentes aparecem na página inicial e todos aparecem na página **Mídias**.
   - **Fotos**: envie fotos do computador ou cole **links de imagem** (como links diretos do Discord em `cdn.discordapp.com`/`media.discordapp.net`) no campo **Adicionar fotos por link**; o painel tenta baixar e otimizar a imagem automaticamente para ela não expirar com o link. Aceita JPG, PNG, WebP ou GIF, até 12 fotos. Várias fotos/links adicionados juntos formam **uma publicação com o mesmo título e descrição** (álbum); cada publicação pode receber mais fotos depois em **+ Adicionar mais fotos** e, ao clicar na foto no site, o visitante vê todas ampliadas com navegação. Preencha **título** (até 120 caracteres) e **descrição** (até 300 caracteres) opcionais, remova fotos ou a publicação inteira e clique em **Salvar fotos**. As publicações mais recentes aparecem na página inicial e todas aparecem na página **Mídias**. Também é possível salvar URLs `http(s)` de imagens via API e usar `legenda` (formato antigo) como descrição. Links de mensagem do Discord (`discord.com/channels/...`) não são aceitos: use o botão direito na imagem → **Copiar link** / **Copiar endereço da imagem**.

   O link **Painel admin** fica discretamente no rodapé das páginas do site. Em produção, use um `VIDEOS_ADMIN_TOKEN` longo e exclusivo e só compartilhe o endereço do painel com o administrador.

### Conta Sandbox do Asaas

1. Acesse `https://sandbox.asaas.com` e crie a conta de testes.
2. Menu do usuário → **Integrações** → aba **Chaves API** → **Gerar chave de API**.
3. Copie a chave para `ASAAS_API_KEY` (ambiente `https://api-sandbox.asaas.com/v3`).
4. Para valer de verdade (dinheiro real), crie a conta de produção em `asaas.com`, gere outra chave e troque `ASAAS_BASE_URL` para `https://api.asaas.com/v3`.

## Endpoints

| Método | Rota | Descrição |
| --- | --- | --- |
| GET | `/api/health` | Diagnóstico (o que está configurado) |
| GET | `/api/videos` | Lista os vídeos (da mais recente para a mais antiga na página Mídias): `[{ "url": "https://...", "titulo": "...", "descricao": "...", "criadoEm": "2026-..." }]` (público) |
| POST | `/api/videos` | Salva a lista de vídeos (`{ "videos": [{ "url": "https://...", "titulo": "...", "descricao": "..." }] }`; título opcional até 120 e descrição opcional até 300 caracteres; aceita lista de URLs em texto; preserva `criadoEm` dos links já existentes). Exige o cabeçalho `x-admin-token` igual a `VIDEOS_ADMIN_TOKEN` |
| GET | `/api/photos` | Lista as fotos: `[{ "id": "...", "url": "data:image/... ou https://...", "titulo": "...", "descricao": "...", "grupo": "album-...", "criadoEm": "2026-..." }]` (público). Fotos com o mesmo `grupo` (álbum/publicação) aparecem juntas no site com um único título/descrição |
| POST | `/api/photos` | Salva a lista de fotos (`{ "photos": [{ "id": "...", "url": "...", "titulo": "...", "descricao": "...", "grupo": "..." }] }`; até 12 fotos, cada URL até ~800 mil caracteres, título até 120 e descrição até 300 caracteres; `grupo` opcional até 64 caracteres `A-Z a-z 0-9 _ -`; aceita `legenda` como descrição; preserva `criadoEm` e ignora URLs repetidas). Exige `x-admin-token` |
| POST | `/api/customers` | Cadastro do cliente no site (`{ "nome", "email", "telefone", "endereco", "cidade", "cpfCnpj" }`); valida os campos, completa um cliente criado por pedido e nunca guarda senha. Retorna 409 se a conta já existir |
| GET | `/api/customers` | **Somente admin** (`x-admin-token`): lista completa de clientes (cadastros + compradores), com CPF/CNPJ completo, endereço, resumo e histórico detalhado de pedidos. Nunca inclui senhas |
| POST | `/api/checkout` | Cria cliente + boleto ou PIX (`pagamento: "BOLETO"` ou `"PIX"`) no Asaas e salva o pedido |
| GET | `/api/orders/:id?email=...` | Status do pedido (usado pelo site para aguardar o pagamento) |
| POST | `/api/webhook/asaas` | Recebe a confirmação do Asaas (valida `asaas-access-token`) |
