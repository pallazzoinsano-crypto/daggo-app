@echo off
title Instalador Daggo ERP 0.0.1
cls
echo ==========================================
echo  Instalador Daggo ERP - Versão 0.0.1
echo ==========================================
echo.

:: Definir caminhos (sem aspas fixas no set)
set "NODE_DIR=C:\Program Files\nodejs"
set "PROJETO_DIR=C:\Users\Dyego\OneDrive\Documentos\Projeto Padrão"
set "DEST_DIR=C:\Program Files\Daggo ERP"
set "DESKTOP=%USERPROFILE%\Desktop"

:: Verificar Node.js
echo Verificando Node.js...
if not exist "%NODE_DIR%\node.exe" (
    echo.
    echo ERRO: Node.exe nao encontrado!
    echo Por favor, instale o Node.js 20+ em https://nodejs.org/
    echo.
    pause
    exit /b 1
)
echo OK: Node.js encontrado
echo.

:: Definir diretorios
echo Criando pasta de instalacao...
if not exist "%DEST_DIR%" (
    mkdir "%DEST_DIR%"
    echo Pasta criada: %DEST_DIR%
) else (
    echo Pasta ja existe: %DEST_DIR%
)

:: Copiar arquivos do site
echo Copiando arquivos do site...
xcopy "%PROJETO_DIR%\index.html" "%DEST_DIR%" /Y /I >nul
xcopy "%PROJETO_DIR%\erp.html" "%DEST_DIR%" /Y /I >nul
xcopy "%PROJETO_DIR%\pdv.html" "%DEST_DIR%" /Y /I >nul
xcopy "%PROJETO_DIR%\entregador.html" "%DEST_DIR%" /Y /I >nul
xcopy "%PROJETO_DIR%\erp.js" "%DEST_DIR%" /Y /I >nul
xcopy "%PROJETO_DIR%\pdv.js" "%DEST_DIR%" /Y /I >nul
xcopy "%PROJETO_DIR%\entregador.js" "%DEST_DIR%" /Y /I >nul
xcopy "%PROJETO_DIR%\erp.css" "%DEST_DIR%" /Y /I >nul
xcopy "%PROJETO_DIR%\pdv.css" "%DEST_DIR%" /Y /I >nul
xcopy "%PROJETO_DIR%\entregador.css" "%DEST_DIR%" /Y /I >nul
xcopy "%PROJETO_DIR%\ia.js" "%DEST_DIR%" /Y /I >nul
xcopy "%PROJETO_DIR%\ia.css" "%DEST_DIR%" /Y /I >nul
xcopy "%PROJETO_DIR%\sw.js" "%DEST_DIR%" /Y /I >nul
xcopy "%PROJETO_DIR%\pwa-update.js" "%DEST_DIR%" /Y /I >nul
xcopy "%PROJETO_DIR%\manifest.webmanifest" "%DEST_DIR%" /Y /I >nul
xcopy "%PROJETO_DIR%\manifest-pdv.webmanifest" "%DEST_DIR%" /Y /I >nul
xcopy "%PROJETO_DIR%\manifest-entregador.webmanifest" "%DEST_DIR%" /Y /I >nul
xcopy "%PROJETO_DIR%\COMO-INSTALAR.md" "%DEST_DIR%" /Y /I >nul
echo OK: Arquivos copiados.

:: Copiar pastas
echo Copando pastas...
xcopy "%PROJETO_DIR%\assets" "%DEST_DIR%\assets" /E /Y /I >nul
xcopy "%PROJETO_DIR%\icons" "%DEST_DIR%\icons" /E /Y /I >nul
xcopy "%PROJETO_DIR%\backend" "%DEST_DIR%\backend" /E /Y /I >nul
echo OK: Pastas copiadas.

:: Criar atalho na area de trabalho
echo Criando atalho na area de trabalho...
if not exist "%DESKTOP%\Daggo ERP.lnk" (
    powershell -Command "
    $wsh = New-Object -ComObject WScript.Shell
    $sc = $wsh.CreateShortcut('%DESKTOP%\Daggo ERP.lnk')
    $sc.TargetPath = '%ProgramFiles%\Microsoft Edge\Application\msedge.exe'
    $sc.Arguments = '--app=http://localhost:3000/erp.html'
    $sc.WorkingDirectory = '%DEST_DIR%'
    $sc.IconLocation = '%DEST_DIR%\icons\daggo-orange-512.png'
    $sc.Save()
    "
    echo Atalho criado na area de trabalho.
) else (
    echo Atalho na area de trabalho ja existe.
)

:: Criar atalho no menu iniciar
echo Criando atalho no menu iniciar...
set "START_MENU=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Daggo ERP.lnk"
if not exist "%START_MENU%" (
    powershell -Command "
    $wsh = New-Object -ComObject WScript.Shell
    $sc = $wsh.CreateShortcut('%START_MENU%')
    $sc.TargetPath = '%ProgramFiles%\Microsoft Edge\Application\msedge.exe'
    $sc.Arguments = '--app=http://localhost:3000/erp.html'
    $sc.WorkingDirectory = '%DEST_DIR%'
    $sc.IconLocation = '%DEST_DIR%\icons\daggo-orange-512.png'
    $sc.Save()
    "
    echo Atalho criado no menu iniciar.
) else (
    echo Atalho no menu iniciar ja existe.
)

:: Criar .bat de inicializacao
echo Criando arquivo de inicializacao...
set "BAT_PATH=%DEST_DIR%\Iniciar Daggo ERP (PC).bat"
if not exist "%BAT_PATH%" (
    echo Creating .bat file...
    cd /d "%DEST_DIR%"
    echo @echo off > "%BAT_PATH%"
    echo setlocal >> "%BAT_PATH%"
    echo cd /d "%%~dp0" >> "%BAT_PATH%"
    echo set PORT=3000 >> "%BAT_PATH%"
    echo. >> "%BAT_PATH%"
    echo where "%NODE_DIR%\node.exe" >nul 2>nul >> "%BAT_PATH%"
    echo if errorlevel 1 ( >> "%BAT_PATH%"
    echo echo Node.js nao encontrado no PATH. >> "%BAT_PATH%"
    echo echo Instale o Node.js 20+ e tente novamente. >> "%BAT_PATH%"
    echo echo pause >> "%BAT_PATH%"
    echo exit /b 1 >> "%BAT_PATH%"
    echo ) >> "%BAT_PATH%"
    echo powershell -NoProfile -Command "if (Get-NetTCPConnection -LocalPort %PORT% -State Listen -ErrorAction SilentlyContinue) { exit 0 } else { exit 1 }" >> "%BAT_PATH%"
    echo if errorlevel 1 ( >> "%BAT_PATH%"
    echo echo Iniciando servidor Daggo (PC)... >> "%BAT_PATH%"
    echo start "Daggo Servidor" cmd /k "cd /d "%%~dp0backend" & "%NODE_DIR%\node.exe" server.mjs" >> "%BAT_PATH%"
    echo timeout /t 2 /nobreak >nul >> "%BAT_PATH%"
    echo ) else ( >> "%BAT_PATH%"
    echo echo Servidor Daggo ja esta rodando na porta %PORT%. >> "%BAT_PATH%"
    echo ) >> "%BAT_PATH%"
    echo set URL=http://localhost:%PORT%/erp.html >> "%BAT_PATH%"
    echo start "" "%ProgramFiles%\Microsoft Edge\Application\msedge.exe" --app="%URL%" >> "%BAT_PATH%"
    echo if exist "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" ( >> "%BAT_PATH%"
    echo start "" "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" --app="%URL%" >> "%BAT_PATH%"
    echo exit /b 0 >> "%BAT_PATH%"
    echo ) >> "%BAT_PATH%"
    echo if exist "%ProgramFiles%\Microsoft\Edge\Application\msedge.exe" ( >> "%BAT_PATH%"
    echo start "" "%ProgramFiles%\Microsoft\Edge\Application\msedge.exe" --app="%URL%" >> "%BAT_PATH%"
    echo exit /b 0 >> "%BAT_PATH%"
    echo ) >> "%BAT_PATH%"
    echo if exist "%ProgramFiles%\Google\Chrome\Application\chrome.exe" ( >> "%BAT_PATH%"
    echo start "" "%ProgramFiles%\Google\Chrome\Application\chrome.exe" --app="%URL%" >> "%BAT_PATH%"
    echo exit /b 0 >> "%BAT_PATH%"
    echo ) >> "%BAT_PATH%"
    echo if exist "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe" ( >> "%BAT_PATH%"
    echo start "" "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe" --app="%URL%" >> "%BAT_PATH%"
    echo exit /b 0 >> "%BAT_PATH%"
    echo ) >> "%BAT_PATH%"
    echo start "" "%URL%" >> "%BAT_PATH%"
    echo OK: Arquivo .bat criado.
) else (
    echo Arquivo .bat ja existe: %BAT_PATH%
)

:: Criar instrucao para celular
echo.
echo ==========================================
echo  Instalacao Concluida!
echo ==========================================
echo.
echo Arquivos instalados em: %DEST_DIR%
echo.
echo 1. Execute 'Daggo ERP' no Menu Iniciar ou Area de Trabalho
echo 2. O servidor comecara e abrira o app em modo standalone (Edge/Chrome)
echo 3. No celular, conecte na mesma Wi-Fi e anote o IP mostrado
echo 4. No Android (Chrome): Menu (>) > 'Adicionar à tela inicial' > 'Instalar'
echo 5. No iPhone (Safari): Botao Compartilhar > 'Adicionar à Tela de Inicio'
echo 6. Abra o app e entre com o codigo do vendedor/entregador (VND/ENT + 8 digitos)
echo.
echo Pressione Ctrl+K em qualquer app para testar a Daggo IA!
echo.
pause