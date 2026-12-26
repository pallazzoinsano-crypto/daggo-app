# Como instalar o Daggo (PC e celular)

O Daggo é um **PWA** (aplicativo web instalável): o **PC** roda o servidor, guarda os dados e usa o **Daggo ERP** para a gestão; o **celular** usa o **Daggo PDV** para vender e o **Daggo Entregas** para os entregadores. Os apps instalados têm ícone próprio, abrem em janela separada e usam o service worker para funcionar offline.

> O antigo aplicativo **Daggo Painel** foi removido. Agora o **ERP** é o sistema de gestão do PC.

## 1. Antes de começar

- **Node.js** instalado no PC (versão 20 ou superior; o projeto está rodando com a v26).
- **PC e celular na mesma rede Wi-Fi**.
- O **PC precisa estar ligado** com o servidor rodando para o celular vender/sincronizar.

## 2. Ligar o servidor no PC

1. Dê dois cliques em **`Iniciar Daggo ERP (PC).bat`** na pasta do projeto.
2. Ele abre a janela preta **“Daggo Servidor”** e o ERP no Edge/Chrome em modo app. **Não feche a janela do servidor** (pode minimizar).
3. Na primeira vez o Windows pode pedir liberação do firewall: marque **Rede privada** e clique em **Permitir acesso**.
4. Se o celular não conseguir abrir a página, execute **`Liberar acesso no celular.bat`** e aceite o pedido de administrador (ele libera a porta TCP 3000 apenas para a rede local).
5. O endereço para o celular aparece na janela do servidor, por exemplo:
   - PDV: `http://192.168.0.126:3000/pdv.html`
   - Entregador: `http://192.168.0.126:3000/entregador.html`

> O IP pode mudar quando o roteador reinicia. Confira sempre na janela do servidor ou rode `ipconfig` no PC. Para não mudar, reserve um IP fixo para o PC no roteador.

**Para o servidor iniciar junto com o Windows:** pressione `Win + R`, digite `shell:startup`, tecle Enter e coloque nessa pasta um atalho para `Iniciar Daggo ERP (PC).bat`.

## 3. Instalar no PC (aplicativo)

Com o servidor ligado, abra no **Edge** ou **Chrome** cada endereço que quiser instalar:

- ERP: `http://localhost:3000/erp.html`
- PDV: `http://localhost:3000/pdv.html`

**No Edge:** clique no ícone de instalar na barra de endereço (monitor com seta) ou no menu `...` → **Apps** → **Instalar este site como aplicativo**.
**No Chrome:** menu `⋮` → **Salvar e compartilhar** → **Instalar página como app** (ou o ícone de instalar na barra de endereço).

Cada um vira um app separado com ícone próprio (laranja). Você pode fixar na barra de tarefas ou no menu Iniciar. Se você já tinha instalado o antigo **Daggo Painel**, desinstale-o pelo menu Iniciar (botão direito → Desinstalar).

> O app instalado **não liga o servidor sozinho**. No dia a dia, rode `Iniciar Daggo ERP (PC).bat` (ou deixe-o na inicialização do Windows) e depois abra os apps instalados.

## 4. Instalar no celular

1. No PC, rode **`Iniciar Daggo ERP (PC).bat`** e deixe o servidor aberto.
2. No celular, conecte-se ao **mesmo Wi-Fi** e abra no navegador:
   **`http://192.168.0.126:3000/pdv.html`** (use o IP mostrado na janela do servidor).
3. Adicione à tela inicial:
   - **Android (Chrome):** menu `⋮` → **Adicionar à tela inicial** (em endereço HTTPS aparece **Instalar app**).
   - **iPhone (Safari):** botão **Compartilhar** → **Adicionar à Tela de Início**.
4. Abra pelo ícone **Daggo PDV**.
5. Na tela de login, o **vendedor** digita o código individual gerado no ERP em **Pessoas → Equipe → Vendedor** (toque no botão de olho para mostrar o código). Quem usa como **administrador** toca em **Entrar como administrador** e informa o `VIDEOS_ADMIN_TOKEN` do `.env`. O status no topo deve ficar **Online**.
6. Para encerrar o acesso ou trocar de pessoa, abra o menu `☰` → **Configurações** → **Sair / trocar acesso**.

### Cadastros de equipe no ERP (códigos de acesso)

No PC, no ERP, abra **Pessoas → Equipe**:

- **Entregador:** cadastro completo em seções — **dados pessoais** (nome completo, CPF, RG, nascimento, telefone/WhatsApp, e-mail), **endereço** (CEP, rua, número, complemento, bairro, cidade, UF), **CNH, veículo e trabalho** (número/categoria/validade da CNH, tipo e modelo do veículo, placa, turno, admissão, observações) e **acesso** (código + Ativo). Deixe **Código de acesso ao app** em branco para o ERP gerar um código automaticamente (ex.: `ENT00000001`, `ENT00000002`...), ou digite um código de sua escolha. Use o botão **Copiar código** na linha do cadastro e envie ao entregador. Esse código é usado no login do **Daggo Entregas**. Desmarcar **Ativo** bloqueia o acesso da pessoa imediatamente.
- **Vendedor:** cadastro com **dados pessoais** e **endereço** (mesmos campos do entregador), **observações** e **acesso** (código + Ativo). O código gerado (ex.: `VND00000001`, `VND00000002`...) é usado no login do **Daggo PDV**; o nome cadastrado aparece nas vendas e nos relatórios. Desmarcar **Ativo** bloqueia o acesso ao PDV.

> Opcionalmente você pode definir um **código geral** em **Configurações → Configurações gerais → Código geral do app do entregador** (ou `DELIVERY_DRIVER_TOKEN` no `.env`), válido para qualquer entregador. Para o PDV, porém, o acesso é sempre pelo código individual do vendedor ou pelo token administrativo.

### App do entregador (Daggo Entregas)

1. No PC, abra o ERP em **Vendas → Entregas**: o endereço da fábrica vem de **Configurações → Configurações gerais → Endereço da fábrica** e é o ponto de partida de todas as rotas.
2. Cadastre os entregadores em **Pessoas → Equipe → Entregador** e copie o código de cada um. Se não quiser usar códigos individuais, defina um código geral em **Configurações gerais** ou `DELIVERY_DRIVER_TOKEN` no `.env` (o campo do ERP tem prioridade). Enquanto nenhum entregador estiver cadastrado e nenhum código geral existir, o app aceita o `VIDEOS_ADMIN_TOKEN` para a primeira configuração.
3. No celular do entregador, abra `http://IP-DO-PC:3000/entregador.html` e adicione à tela inicial (mesmos passos do PDV). O app instalado chama-se **Daggo Entregas**.
4. Na tela de login, digite o código do entregador. O app carrega as entregas ativas do ERP com cliente, telefone, endereço, venda, nota fiscal/comprovante e observações.
5. Em **Rota**, marque os clientes que serão atendidos e toque em **Calcular melhor rota**: o app mostra o mapa, a ordem otimizada das paradas, a distância e o tempo estimado entre cada ponto. Toque em **Iniciar rota** para colocar as entregas selecionadas em **Em rota**.
6. Em **Entregas** (ou nos cartões da rota), abra **Detalhes** para ligar, chamar no WhatsApp, copiar o endereço, ver a rota individual até o cliente e abrir a **nota fiscal / comprovante** (com opção de imprimir ou salvar em PDF).
7. Ao chegar no cliente, toque em **Finalizar entrega** e confirme. O status vai para **Entrega finalizada** no ERP. Se precisar corrigir, abra a entrega finalizada e use **Reabrir entrega**.

> O app do entregador guarda a última lista de entregas no celular: sem conexão ele continua mostrando os dados salvos, mas **iniciar, finalizar ou reabrir entregas e calcular rotas exigem conexão com o servidor e internet no PC** (OpenStreetMap/OSRM). Endereços sem número reconhecido no mapa usam o centro da cidade como aproximação e aparecem com aviso e marcador tracejado.

### App completo no celular: use HTTPS

Pela rede local com `http://192.168.x.x` o celular cria um **atalho** na tela inicial e o PDV funciona normalmente enquanto o PC estiver acessível. Porém o navegador só ativa o modo instalado completo (WebAPK no Android, service worker e abertura do app sem carregar do servidor) em **HTTPS**.

Opções para ter HTTPS no celular:

- **Tailscale (recomendado, privado):** instale o Tailscale no PC e no celular com a mesma conta; no PC execute `tailscale serve --bg 3000`; abra no celular o endereço `https://NOME-DO-PC.SUA-REDE.ts.net/pdv.html` e instale o app. Funciona também fora de casa, desde que o PC esteja ligado e com Tailscale ativo.
- **Cloudflare Tunnel:** no PC execute `cloudflared tunnel --url http://localhost:3000` e use o endereço `https://...trycloudflare.com/pdv.html` no celular. O endereço é público enquanto o túnel estiver rodando; use apenas se isso for aceitável.

## 5. Uso diário

- **PC (gestão):** `Iniciar Daggo ERP (PC).bat` → servidor no ar → abra o app **Daggo ERP**. É nele que ficam cadastros, estoque, financeiro, fiscal, relatórios, fechamento de caixa, vendas e entregas.
- **Celular (vendas):** abra o ícone **Daggo PDV** e entre com o código do vendedor (ou com o token administrativo). Sem conexão ou sem servidor, a venda fica salva como pendente no aparelho e é sincronizada depois em **Vendas do dia** ou automaticamente quando a conexão volta. O vendedor vê suas próprias vendas do dia; fechar caixa e emitir NFC-e local são ações do acesso administrativo.
- **Celular (entregas):** abra o ícone **Daggo Entregas**. As entregas cadastradas em **Vendas → Entregas** no ERP aparecem para o entregador; os status alterados no app (Preparando → Em rota → Entrega finalizada) são gravados no mesmo ERP e aparecem também no mapa do PC.
- Para vender com pagamento dividido, cliente, desconto, frete, tabela de preços e vendedor, use o PDV normalmente.

### Salvamento automático e atualização automática

- **ERP:** toda alteração é salva automaticamente no servidor do PC (inclusive os campos de configurações, que são gravados alguns instantes após a digitação). O ícone no topo mostra `Salvo` com a hora do último salvamento; você pode tocar nele para forçar um salvamento imediato. Não é mais preciso clicar em **Salvar** para registrar alterações.
- **Celular (PDV e Entregas):** os apps verificam automaticamente se existe uma versão nova no servidor (a cada 2 minutos, ao voltar para o app e ao reconectar a internet). Quando há atualização, o app baixa e recarrega sozinho para usar a nova versão, sem precisar desinstalar nem reinstalar. Os dados salvos no aparelho (sessão, catálogo em cache e vendas pendentes) são preservados. Observe que o PC precisa estar ligado com o servidor rodando para que o celular receba a atualização.

## 6. Problemas comuns

| Problema | O que verificar |
| --- | --- |
| Celular não abre a página | Servidor está rodando no PC? Mesmo Wi-Fi? Rodou `Liberar acesso no celular.bat`? O IP mudou? O roteador não está com isolamento de clientes (AP isolation)? |
| Opção “Instalar app” não aparece no celular | Está acessando por HTTP na rede local; use o atalho “Adicionar à tela inicial” ou configure HTTPS (Tailscale/Cloudflare). |
| Ícone ou app desatualizado | Desinstale o app, limpe os dados do site no navegador e instale novamente. |
| App instalado no PC não abre | O servidor está desligado; rode `Iniciar Daggo ERP (PC).bat`. |
| Código inválido no PDV | Confira o código em **Pessoas → Equipe → Vendedor** (o vendedor precisa estar **Ativo**). Para acesso administrativo use `VIDEOS_ADMIN_TOKEN` do `.env`. |
| Token inválido no ERP | Use o valor exato de `VIDEOS_ADMIN_TOKEN` no `.env`; se alterar o `.env`, reinicie o servidor. |
| Código inválido no app do entregador | Confira o código individual em **Pessoas → Equipe → Entregador** (o entregador precisa estar **Ativo**) ou o código geral em Configurações gerais / `DELIVERY_DRIVER_TOKEN` no `.env` (reinicie o servidor se alterou o `.env`). Com entregadores cadastrados, o token administrativo não entra no app. |
| Rota não calculada no app do entregador | O PC precisa estar com internet para falar com OpenStreetMap/OSRM. Endereços incompletos podem não ser localizados: complete rua, número, bairro e cidade no cadastro da entrega e calcule novamente. |
| App do entregador desatualizado | Feche e abra o app; se necessário, desinstale, limpe os dados do site e adicione novamente à tela inicial (o cache do service worker foi atualizado). |

## Arquivos usados na instalação

- `Iniciar Daggo ERP (PC).bat` — liga o servidor e abre o ERP em modo app.
- `Liberar acesso no celular.bat` — cria a regra de firewall para a porta 3000 na rede local (pede administrador).
- `manifest-pdv.webmanifest`, `manifest-erp.webmanifest`, `manifest-entregador.webmanifest` — dados dos apps instaláveis.
- `entregador.html`, `entregador.css`, `entregador.js` — app do entregador (Daggo Entregas); `entregador.html` também é acessível pelo botão **Entregas** no topo do ERP e por **Vendas → Entregas**.
- `pdv.html`, `pdv.css`, `pdv.js` — app do PDV; `erp.html`, `erp.css`, `erp.js` — ERP.
- `sw.js` — service worker (cache offline).
- `icons/` — ícones PNG dos apps (192, 512, maskable e Apple touch).
