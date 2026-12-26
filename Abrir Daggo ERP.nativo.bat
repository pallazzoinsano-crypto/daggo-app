@echo off
title Daggo ERP - Aplicativo Nativo Windows 0.0.1
cls
echo.
echo ==========================================
echo  Daggo ERP - Versão 0.0.1
echo  Aplicativo Nativo para Windows
echo ==========================================
echo.

:: Verificar Node.js
echo Verificando Node.js...
set "NODE_PATH=C:\Program Files\nodejs\node.exe"
if not exist "%NODE_PATH%" (
    echo.
    echo ERRO: Node.js nao encontrado!
    echo Por favor, instale o Node.js 20+ em https://nodejs.org/
    echo.
    pause
    exit /b 1
)
echo OK: Node.js encontrado
echo.

:: Verificar navegadores
set "EDGE_PATH=C:\Program Files\Microsoft Edge\Application\msedge.exe"
set "CHROME_PATH=C:\Program Files\Google\Chrome\Application\chrome.exe"

:: Iniciar servidor em background
echo Iniciando servidor Daggo (PC)...
echo.
start /b "DaggoServidor" cmd /c "cd C:\Users\Dyego\OneDrive\Documentos\Projeto Padrão\backend & node server.mjs"
timeout /t 3 /nobreak >nul

:: Abrir Edge em modo Aplicativo Nativo (sem barra de endereço, sem abas)
echo Abrindo Daggo ERP em modo aplicativo nativo...
echo.
set "URL=http://localhost:3000/erp.html"

if exist "%EDGE_PATH%" (
    echo Usando Edge...
    start "" "%EDGE_PATH%" --app="%URL%"
) else if exist "%CHROME_PATH%" (
    echo Usando Chrome...
    start "" "%CHROME_PATH%" --app="%URL%"
) else (
    echo.
    echo Navegador nao encontrado automaticamente.
    echo URLs possiveis:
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
echo  - A janela do Edge/Chrome agora funciona como um aplicativo nativo:
echo    * Sem barra de endereço
echo    * Sem abas no topo
echo    * Somente o Daggo ERP
echo.
echo  - Pressione Ctrl+K para abrir a Daggo IA
echo.
echo  - No celular, use "Adicionar à tela inicial" para o PDV/Entregas
echo.
echo  - Para fechar: Feche a janela do Edge/Daggo ERP
echo.
pause