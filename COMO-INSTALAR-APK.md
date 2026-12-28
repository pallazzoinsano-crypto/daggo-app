# Daggo PDV e Daggo Entregas - aplicativos Android (APK)

Os APKs são cascas Android (WebView) com as telas atuais do Daggo embutidas em
`assets/www` e conectadas ao servidor configurado no aparelho. O PC continua
sendo o servidor: o celular precisa estar na mesma rede Wi-Fi com o Daggo ERP
ligado.

## Arquivos gerados

Pasta: `D:\Daggo Instaladores\APK\`

| Aplicativo | Pacote | Versão | Arquivo |
| --- | --- | --- | --- |
| Daggo PDV | `br.com.daggoquimica.pdv` | 1.2 (versionCode 3) | `Daggo-PDV.apk` / `Daggo-PDV-1.2.apk` |
| Daggo Entregas | `br.com.daggoquimica.entregas` | 1.1 (versionCode 2) | `Daggo-Entregas.apk` / `Daggo-Entregas-1.1.apk` |

As versões antigas foram guardadas em `D:\Daggo Instaladores\APK\antigos\`.

## Instalação no celular

1. Antes de trocar, se houver vendas pendentes/entregas offline no aparelho,
   conecte ao servidor e sincronize tudo (o app antigo usa outra assinatura).
2. **Desinstale o app antigo** (Daggo PDV / Daggo Entregas) no celular. Uma vez
   só: o APK antigo foi assinado com uma chave que não está mais disponível, e o
   Android não aceita instalar por cima com assinatura diferente.
3. Copie o APK novo para o celular (WhatsApp, cabo USB, Google Drive etc.) e
   abra o arquivo. Permita "instalar apps desconhecidos" para o aplicativo usado
   na transferência, se o Android pedir.
4. Abra o app e permita câmera (leitura de código de barras do PDV) e localização
   (rotas do entregador).
5. Na tela de login, toque em **Configurar servidor** e informe o endereço do PC,
   por exemplo `http://192.168.0.126:3000` (ou use o campo dentro das
   configurações do PDV). O padrão continua sendo `http://192.168.0.126:3000`.

Depois desta primeira instalação, os próximos APKs gerados com o mesmo keystore
podem ser instalados por cima, sem desinstalar e sem perder dados locais.

## Como gerar novamente

Requisitos: JDK 17 e Android SDK (build-tools + platform) nesta máquina.

```powershell
powershell -ExecutionPolicy Bypass -File mobile\build-apk.ps1
```

Opções úteis:

```powershell
powershell -ExecutionPolicy Bypass -File mobile\build-apk.ps1 -Only pdv
powershell -ExecutionPolicy Bypass -File mobile\build-apk.ps1 -Only entregas
```

O script copia os arquivos web atuais (`pdv.*`, `entregador.*`, `ia.*`,
`daggo-config.js`, `assets`, `icons`, `vendor\leaflet`), remove fontes externas
do Google e parâmetros `?v=` dos HTMLs, injeta `daggo-config.js` e gera os APKs
assinados em `D:\Daggo Instaladores\APK\`.

Para publicar uma nova versão do app, aumente `VersionCode` (sempre maior que o
anterior) e `VersionName` no array `$apps` de `mobile\build-apk.ps1`. As telas
dentro do APK são um snapshot: atualizações de HTML/CSS/JS feitas no projeto só
chegam ao celular gerando e instalando um APK novo.

## Assinatura

- Keystore estável gerado nesta máquina:
  `D:\Daggo Instaladores\APK\keystore\daggo-mobile.keystore`
- Alias: `daggo`
- Senha: arquivo `senha.txt` ao lado do keystore (ou variável
  `DAGGO_KEYSTORE_PASS`).
- SHA-256 do certificado:
  `a96311bd7a9e8b7f8a4290b78a0618281f54a60f0c99ff96d533e048cc213151`

**Faça backup do keystore e da senha.** O keystore fica fora do repositório
público e não deve ser commitado. Se ele for perdido, será preciso gerar outra
chave e desinstalar/reinstalar os apps nos celulares novamente.
