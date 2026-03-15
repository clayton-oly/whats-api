# Whats API

API REST em Node.js para integração com WhatsApp Web usando `@whiskeysockets/baileys`, com persistência de autenticação/sessão no MongoDB.

## Recursos

- Geração e consulta de QR Code em JSON
- Restauração de sessão após reinício da aplicação
- Logout com limpeza da sessão persistida
- Reconexão manual e reconexão automática com backoff simples
- Consulta de foto de perfil por número de telefone
- CORS liberado para qualquer origem
- Estrutura leve, separada por camadas e pronta para deploy

## Estrutura

```text
.
|-- .env.example
|-- package.json
|-- README.md
`-- src
    |-- app.js
    |-- server.js
    |-- config
    |   |-- database.js
    |   `-- env.js
    |-- controllers
    |   `-- whatsapp.controller.js
    |-- routes
    |   `-- whatsapp.routes.js
    |-- services
    |   `-- whatsapp.service.js
    `-- utils
        |-- httpError.js
        `-- phone.js
```

## Pré-requisitos

- Node.js 18 ou superior
- MongoDB acessível localmente ou na nuvem

## Instalação

```bash
npm install
```

## Configuração do `.env`

Copie o arquivo de exemplo:

```bash
cp .env.example .env
```

No Windows PowerShell:

```powershell
Copy-Item .env.example .env
```

Preencha as variáveis:

```env
PORT=3000
MONGODB_URI=mongodb://127.0.0.1:27017/whats-api
SESSION_NAME=default
CORS_ORIGIN=*
QR_TTL_MS=60000
PHOTO_TIMEOUT_MS=20000
PHOTO_RETRY_INTERVAL_MS=2000
LOG_LEVEL=info
```

## Como rodar localmente

Desenvolvimento:

```bash
npm run dev
```

Produção:

```bash
npm start
```

Ao subir a aplicação, o boot já:

1. conecta no MongoDB
2. tenta restaurar a sessão do WhatsApp do `SESSION_NAME`
3. gera um novo QR se a sessão não existir ou estiver inválida

## Endpoints

### `GET /health`

Resposta de saúde da API.

### `GET /api/whatsapp/status`

Retorna o estado atual:

```json
{
  "success": true,
  "status": "disconnected",
  "hasQr": false,
  "sessionName": "default"
}
```

### `GET /api/whatsapp/qr`

Se houver QR:

```json
{
  "success": true,
  "status": "qr_pending",
  "qr": "data:image/png;base64,...",
  "generatedAt": "2026-03-15T10:00:00.000Z",
  "expiresInMs": 60000
}
```

Se a sessão já estiver autenticada:

```json
{
  "success": true,
  "status": "ready",
  "message": "Sessão já autenticada"
}
```

### `GET /api/whatsapp/qr/image`

Retorna o QR diretamente como `image/png`, ideal para abrir no navegador ou embutir em uma tag `<img>`.

Se ainda não houver QR disponível, a API responde com JSON de erro.

### `POST /api/whatsapp/logout`

Faz logout do WhatsApp, apaga a sessão persistida no MongoDB e força a geração de um novo QR.

### `POST /api/whatsapp/reconnect`

Reinicializa manualmente a conexão do socket.

### `GET /api/whatsapp/photo/:phone`

Exemplo:

```text
/api/whatsapp/photo/5511999999999
```

Regras do telefone:

- remove espaços, parênteses, traços e símbolos
- aceita com ou sem `+55`
- se vier somente com DDD + número no padrão brasileiro, o serviço prefixa `55`

Sucesso:

```json
{
  "success": true,
  "phone": "5511999999999",
  "photoUrl": "https://example.com/photo.jpg",
  "attempts": 3
}
```

Sem foto dentro do tempo limite:

```json
{
  "success": false,
  "phone": "5511999999999",
  "photoUrl": null,
  "message": "Foto não encontrada dentro do tempo limite",
  "attempts": 10
}
```

Possíveis retornos de erro:

- `400` para telefone inválido
- `404` se o número não existir no WhatsApp
- `503` se a conexão do WhatsApp ainda não estiver pronta

## Testes rápidos no Postman ou Insomnia

1. Faça `GET /api/whatsapp/status`
2. Faça `GET /api/whatsapp/qr`
3. Escaneie o QR pelo WhatsApp no celular
4. Confirme com `GET /api/whatsapp/status`
5. Teste `GET /api/whatsapp/photo/:phone`

## Exemplos com `curl`

```bash
curl http://localhost:3000/health
```

```bash
curl http://localhost:3000/api/whatsapp/status
```

```bash
curl http://localhost:3000/api/whatsapp/qr
```

```bash
curl http://localhost:3000/api/whatsapp/qr/image --output qr.png
```

```bash
curl http://localhost:3000/api/whatsapp/photo/5511999999999
```

```bash
curl -X POST http://localhost:3000/api/whatsapp/logout
```

```bash
curl -X POST http://localhost:3000/api/whatsapp/reconnect
```

## Deploy em Koyeb ou Render

### Render

1. Crie um novo `Web Service`
2. Conecte o repositório
3. Configure:
   - Build Command: `npm install`
   - Start Command: `npm start`
4. Adicione as variáveis de ambiente do `.env`
5. Use um MongoDB em nuvem, como MongoDB Atlas

### Koyeb

1. Crie um novo serviço web
2. Aponte para o repositório
3. Configure o comando de execução como `npm start`
4. Defina as variáveis de ambiente
5. Garanta que o MongoDB esteja acessível publicamente para a aplicação

## Limitações importantes

- O WhatsApp Web pode invalidar a sessão a qualquer momento
- Em hospedagens gratuitas, a aplicação pode dormir ou reiniciar, o que pode exigir nova reconexão
- Se a sessão for considerada inválida pelo WhatsApp, os dados persistidos são limpos e um novo QR será necessário
- A URL da foto de perfil depende da disponibilidade do número no WhatsApp e das permissões do contato
- Como a biblioteca depende do comportamento atual do WhatsApp Web, mudanças externas podem afetar a estabilidade da sessão
