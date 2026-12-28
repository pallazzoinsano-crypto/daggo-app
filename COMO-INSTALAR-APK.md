# Daggo PDV e Daggo Entregas - aplicativos Android (APK)

Os APKs são cascas Android (WebView) com as telas atuais do Daggo embutidas em
`assets/www` e conectadas ao servidor configurado no aparelho. O PC continua
sendo o servidor: o celular precisa estar na mesma rede Wi-Fi com o Daggo ERP
ligado.

A partir da versão **1.0.5**, os dois apps têm atualização automática pelo GitHub
Releases: ao abrir o app (ou voltar para ele depois de 15 minutos), o Android
consulta a última Release, baixa o APK novo e abre o instalador. O ícone
**Atualizar aplicativo** na barra superior (e os botões **Atualizar agora /
Verificar atualização** no menu/cartão/configurações) também dispara essa
verificação na hora. O Android sempre pede uma confirmação final na tela de
instalação; depois de permitir "instalar apps desconhecidos" para o Daggo na
primeira atualização, basta tocar em **Atualizar/Instalar**.

## Arquivos gerados e publicados

Pasta local: `D:\Daggo Instaladores\APK\`

| Aplicativo | Pacote | Arquivo | Onde baixar |
| --- | --- | --- | --- |
| Daggo PDV | `br.com.daggoquimica.pdv` | `Daggo-PDV.apk` | GitHub Releases (asset `Daggo-PDV.apk`) |
| Daggo Entregas | `br.com.daggoquimica.entregas` | `Daggo-Entregas.apk` | GitHub Releases (asset `Daggo-Entregas.apk`) |

As duas versões usam o mesmo número de versão da Release do Daggo (ex.: Release
`v1.0.5` gera APKs `1.0.5`). As versões antigas dos APKs (1.2/1.1) foram
guardadas em `D:\Daggo Instaladores\APK\antigos\`.

## Instalação no celular

1. Antes de trocar, se houver vendas pendentes/entregas offline no aparelho,
   conecte ao servidor e sincronize tudo (o app antigo usa outra assinatura).
2. **Desinstale o app antigo** (Daggo PDV / Daggo Entregas) no celular. Uma vez
   só: o APK antigo foi assinado com uma chave que não está mais disponível, e o
   Android não aceita instalar por cima com assinatura diferente.
3. Baixe os APKs na Release mais recente em
   `https://github.com/pallazzoinsano-crypto/daggo-app/releases` (arquivos
   `Daggo-PDV.apk` e `Daggo-Entregas.apk`) ou copie de
   `D:\Daggo Instaladores\APK\`. Abra o arquivo no celular e permita "instalar
   apps desconhecidos" para o aplicativo usado na transferência, se o Android
   pedir.
4. Abra o app e permita câmera (leitura de código de barras do PDV) e localização
   (rotas do entregador). O Android também pode pedir para permitir "instalar
   apps desconhecidos" para o Daggo PDV/Entregas na primeira atualização
   automática; aceite para que as próximas sejam baixadas e abertas sozinhas.
5. Na tela de login, toque em **Configurar servidor** e informe o endereço do PC,
   por exemplo `http://192.168.0.126:3000` (ou use o campo dentro das
   configurações do PDV). O padrão continua sendo `http://192.168.0.126:3000`.

Depois desta primeira instalação, os próximos APKs publicados são baixados e
instalados por cima automaticamente, sem desinstalar e sem perder dados locais.

## Como publicar uma atualização (automático)

Basta enviar o código para a branch `main`:

```powershell
git add .
git commit -m "descrição da atualização"
git push origin main
```

O GitHub Actions calcula a próxima versão (`1.0.4`, `1.0.5`, `1.0.6`, ...),
gera o instalador do PC e os dois APKs Android com essa mesma versão, e publica
tudo na mesma Release (`v1.0.5`, `v1.0.6`, ...):

- `Daggo-ERP-Setup-<versão>.exe`, `.blockmap` e `latest.yml` (PC)
- `Daggo-PDV.apk` (Android)
- `Daggo-Entregas.apk` (Android)

Os PCs atualizam pelo `latest.yml` e os celulares pelo APK do GitHub Releases.
Não é preciso anexar arquivos manualmente na Release.

## Como gerar os APKs manualmente

Requisitos: JDK 17 e Android SDK (build-tools + platform) nesta máquina.

```powershell
powershell -ExecutionPolicy Bypass -File mobile\build-apk.ps1 -Version 1.0.6
```

Opções úteis:

```powershell
powershell -ExecutionPolicy Bypass -File mobile\build-apk.ps1 -Version 1.0.6 -Only pdv
powershell -ExecutionPolicy Bypass -File mobile\build-apk.ps1 -Version 1.0.6 -Only entregas
```

Se `-Version` não for informado, o script lê a versão de `desktop\package.json`.
O script copia os arquivos web atuais (`pdv.*`, `entregador.*`, `ia.*`,
`daggo-config.js`, `assets`, `icons`, `vendor\leaflet`), remove fontes externas
do Google e parâmetros `?v=` dos HTMLs, injeta `daggo-config.js` e gera os APKs
assinados em `D:\Daggo Instaladores\APK\`.

As telas dentro do APK são um snapshot: atualizações de HTML/CSS/JS feitas no
projeto só chegam ao celular gerando e instalando um APK novo — o que acontece
automaticamente a cada push na `main` pelo workflow do GitHub Actions.

## Assinatura

- Keystore estável gerado nesta máquina:
  `D:\Daggo Instaladores\APK\keystore\daggo-mobile.keystore`
- Alias: `daggo`
- Senha: arquivo `senha.txt` ao lado do keystore (ou variável
  `DAGGO_KEYSTORE_PASS`).
- SHA-256 do certificado:
  `a96311bd7a9e8b7f8a4290b78a0618281f54a60f0c99ff96d533e048cc213151`
- No GitHub Actions, o keystore e a senha ficam nos secrets cifrados
  `DAGGO_KEYSTORE_BASE64` e `DAGGO_KEYSTORE_PASS` do repositório.

**Faça backup do keystore e da senha.** O keystore fica fora do repositório
público e não deve ser commitado. Se ele for perdido (ou os secrets do GitHub
forem apagados), será preciso gerar outra chave e desinstalar/reinstalar os apps
nos celulares novamente.
