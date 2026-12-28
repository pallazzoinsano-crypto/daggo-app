# Como publicar atualizações do Daggo ERP

A partir da versão **1.0.4**, o aplicativo instalado no PC verifica sozinho o GitHub Releases,
baixa a atualização em segundo plano e instala/reabre o programa automaticamente
(quando o aplicativo é fechado ou após 2 minutos de ociosidade do PC).

## O que você precisa fazer para publicar

Só é necessário enviar o código para a branch `main` do GitHub:

```powershell
git add .
git commit -m "descrição da atualização"
git push origin main
```

Também dá para publicar manualmente pela aba **Actions** do GitHub em
**Publicar instalador e atualização** -> **Run workflow**.

Ao receber o push, o GitHub Actions:

1. Calcula a próxima versão (`1.0.4`, `1.0.5`, ...).
2. Gera o instalador `Daggo-ERP-Setup-<versão>.exe`.
3. Cria uma Release no GitHub com o instalador, o `.blockmap` e o `latest.yml`.
4. Os PCs com a versão 1.0.4 ou superior baixam e instalam a nova versão sozinhos.

Não é preciso alterar a versão manualmente no `package.json` nem anexar arquivos na Release.

## Primeira instalação com atualização automática

O instalador **1.0.4** é o primeiro com o atualizador automático. Quem estiver na 1.0.3
ou anterior precisa instalar a 1.0.4 uma única vez; depois disso as próximas versões
são instaladas automaticamente.

## Observações

- O repositório precisa continuar público (`pallazzoinsano-crypto/daggo-app`) para que o
  aplicativo baixe as atualizações sem token.
- Os dados do usuário ficam em `%APPDATA%\Daggo ERP` e são preservados nas atualizações.
- Se a aba **Actions** estiver desativada nas configurações do repositório, ative-a.
- O instalador não é assinado digitalmente; o Windows SmartScreen pode avisar na
  primeira instalação manual.
