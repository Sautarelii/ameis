# Amies Studio Beauty — Sistema de Fidelidade

Sistema completo (front-end + back-end + banco de dados PostgreSQL) pronto para hospedar no [Render](https://render.com).

## O que mudou em relação ao protótipo original
- Antes: dados salvos no `localStorage` do navegador (não compartilhados entre dispositivos, se perdiam ao limpar o cache).
- Agora: dados salvos num banco **PostgreSQL** real, com senhas protegidas por hash (bcrypt) e autenticação por token (JWT).

---

## Passo 1 — Criar o banco de dados PostgreSQL gratuito (Neon)

O Render não oferece mais banco Postgres gratuito permanente, então vamos usar o **Neon** (gratuito para sempre, sem cartão de crédito):

1. Acesse https://neon.tech e crie uma conta gratuita.
2. Crie um novo projeto (Create Project).
3. Copie a **Connection string** que aparece no painel (algo como `postgresql://usuario:senha@ep-xxxx.neon.tech/neondb?sslmode=require`). Você vai usar isso no Passo 3.

## Passo 2 — Subir o código para o GitHub

O Render precisa de um repositório para fazer o deploy.

1. Crie uma conta gratuita em https://github.com (se ainda não tiver).
2. Crie um novo repositório (pode ser privado), por exemplo `amies-studio-beauty`.
3. No seu computador, dentro da pasta deste projeto, rode:
   ```bash
   git init
   git add .
   git commit -m "Primeira versão"
   git branch -M main
   git remote add origin https://github.com/SEU-USUARIO/amies-studio-beauty.git
   git push -u origin main
   ```

## Passo 3 — Criar o serviço no Render

1. Acesse https://render.com e crie uma conta gratuita (pode entrar direto com o GitHub).
2. Clique em **New +** → **Web Service**.
3. Conecte o repositório `amies-studio-beauty` que você acabou de criar.
4. O Render vai detectar o arquivo `render.yaml` automaticamente e sugerir a configuração. Confirme.
5. Nas variáveis de ambiente, preencha:
   - `DATABASE_URL` → cole a connection string do Neon (Passo 1)
   - `ADMIN_PASSWORD` → escolha uma senha forte para o administrador (troque a senha padrão!)
   - (`JWT_SECRET` já é gerado automaticamente pelo Render)
6. Clique em **Create Web Service**. Em 2-3 minutos o site estará no ar num endereço tipo `https://amies-studio-beauty.onrender.com`.

> No plano gratuito do Render, o site "dorme" depois de alguns minutos sem uso e demora ~30s para acordar no primeiro acesso. Isso é normal e não afeta os dados salvos no banco.

## Passo 4 — Testar

- Acesse a URL gerada pelo Render.
- Entre com o telefone e senha do administrador que você definiu (`ADMIN_PHONE` / `ADMIN_PASSWORD`).
- Cadastre uma cliente de teste e lance um procedimento para conferir se tudo grava certinho.

## Passo 5 (opcional) — Domínio próprio

Se você registrar um domínio (ex: `amiesstudio.com.br`), no painel do Render vá em **Settings → Custom Domains** e siga as instruções para apontar o domínio (é só configurar um registro DNS no lugar onde você comprou o domínio).

---

## Rodando localmente (para testar antes de subir)

```bash
npm install
cp .env.example .env
# edite o .env com sua DATABASE_URL do Neon
npm start
```
Acesse http://localhost:3000

---

## Importante: verificação por SMS no cadastro

Hoje o código de verificação de SMS é **simulado** — ele aparece na própria tela ao se cadastrar, para não depender de um serviço pago de SMS. Para enviar SMS de verdade, será necessário integrar um provedor como Twilio ou Zenvia (isso tem custo por mensagem). Se quiser, posso te ajudar a integrar isso depois.

## Estrutura do projeto
```
amies/
├── server.js          # servidor Express + todas as rotas de API
├── db.js              # conexão com PostgreSQL e criação das tabelas
├── package.json
├── render.yaml         # configuração de deploy automático no Render
├── .env.example
└── public/
    ├── index.html
    ├── style.css
    └── app.js          # front-end (agora conectado à API, não mais localStorage)
```
