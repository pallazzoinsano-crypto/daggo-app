@echo off
chcp 65001 >nul
title Daggo ERP - Abrir Sistema

echo ==========================================
echo  Daggo ERP - Iniciando...
echo ==========================================
echo.

:: Verificar Node.js
where node >nul 2>&1
if errorlevel 1 (
    echo ERRO: Node.js nao encontrado.
    echo Instale em https://nodejs.org/
    pause
    exit /b 1
)
echo OK: Node.js encontrado
echo.

:: Iniciar servidor em background (pasta backend do projeto atual)
echo Iniciando servidor Daggo na porta 3109...
start /b "DaggoServidor" cmd /c "cd /d "%~dp0backend" & node server.mjs"
timeout /t 4 /nobreak >nul

:: URL do ERP
set "URL=http://localhost:3109/erp.html"

:: Tentar abrir Edge ou Chrome em modo aplicativo
set "EDGE_PATH=C:\Program Files\Microsoft Edge\Application\msedge.exe"
set "CHROME_PATH=C:\Program Files\Google\Chrome\Application\chrome.exe"

if exist "%EDGE_PATH%" (
    echo Abrindo Edge (modo aplicativo)...
    start "" "%EDGE_PATH%" --app="%URL%"
) else if exist "%CHROME_PATH%" (
    echo Abrindo Chrome (modo aplicativo)...
    start "" "%CHROME_PATH%" --app="%URL%"
) else (
    echo.
    echo Navegador nao encontrado automaticamente.
    echo Abra manualmente no navegador:
    echo %URL%
    echo.
    pause
    exit /b 1
)

echo.
echo ==========================================
echo  Daggo ERP aberto com sucesso!
echo ==========================================
echo.
echo  - Janela do navegador funciona como aplicativo nativo
echo  - Se aparecer tela de login: usuario admin, senha min 3 caracteres
echo  - Para fechar: feche a janela do navegador
echo.
pause