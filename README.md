# Escala Nacional

Sistema de escalas de trabalho com regras da CLT, da **EC nº 141/2026** e da **Portaria MTE nº 2.041/2026**, com acesso por **e-mail e senha**.

## Como rodar no seu computador

1. Instale o **Node.js 22.13 ou mais novo** (https://nodejs.org).
2. Abra o terminal nesta pasta e rode:
   ```
   npm install
   npm run build
   npm start
   ```
3. Abra **http://localhost:3000**. No primeiro acesso, crie a conta do administrador do escritório.
4. Em **Empresas clientes**, cadastre cada cliente. Em **Usuários e acessos**, crie os logins.

Para desenvolver (recarrega sozinho ao salvar arquivos): `npm run dev`.

## Escritório e clientes

Cada empresa cliente tem escala, funcionários, turnos, parâmetros e feriados **separados**. O servidor bloqueia o acesso de um cliente aos dados de outro.

| Quem | Vê | Pode |
|---|---|---|
| Escritório · Administrador | Todas as empresas | Tudo: cadastrar empresas, usuários de qualquer cliente, suspender acessos |
| Escritório · Edita | Todas as empresas | Editar escalas de todos os clientes |
| Escritório · Só consulta | Todas as empresas | Consultar e imprimir |
| Cliente · Administrador | Só a própria empresa | Editar; cadastrar logins da própria equipe **se o escritório liberar** para aquela empresa |
| Cliente · Edita | Só a própria empresa | Editar escala, funcionários, turnos e parâmetros |
| Cliente · Só consulta | Só a própria empresa | Consultar e imprimir |

- **Logo e contato**: o administrador do escritório envia a logo e informa telefone (com link de WhatsApp) e e-mail; aparecem no login, no menu e no rodapé para todos os usuários.
- **Painel do escritório**: todos os clientes no mês, com infrações, horas extras e a ocorrência mais comum de cada empresa.
- **Suspender empresa**: bloqueia na hora todos os usuários do cliente; o escritório continua vendo os dados. Excluir só é possível depois de suspender, digitando o nome da empresa.
- Se duas pessoas salvarem a mesma escala ao mesmo tempo, a segunda recebe um aviso para recarregar, sem apagar o trabalho da primeira.
- Quem recebe uma senha inicial é lembrado de trocá-la no primeiro acesso.

**Esqueceu a senha do administrador?** No servidor: `npm run redefinir-senha -- email@escritorio.com NovaSenha123`

**Vindo da versão anterior?** A escala existente vira a empresa “Minha empresa” automaticamente, e os usuários antigos passam a ser da equipe do escritório. Renomeie a empresa em Empresas clientes.

## Segurança

- Senhas guardadas com **scrypt** e sal aleatório; ninguém consegue lê-las.
- Sessão em cookie `HttpOnly` / `SameSite=Lax`, válida por 7 dias; sair encerra a sessão.
- Bloqueio de 15 minutos após 8 senhas erradas.
- Proteção contra requisições de outros sites (CSRF).
- Senha mínima: 8 caracteres com letras e números.

## Colocar na internet

**Passo a passo completo para o Render: veja `PUBLICAR-NO-RENDER.md`.** O arquivo `render.yaml` já deixa tudo configurado.

### Outros servidores

Qualquer servidor com Node 22 serve (VPS, Render, Railway, Fly.io). Use **HTTPS** e configure:

```
PORT=3000
DATA_DIR=/caminho/persistente
COOKIE_SECURE=true
TRUST_PROXY=true
SETUP_TOKEN=um-codigo-longo-e-secreto   # exigido no primeiro acesso
```

O servidor grava uma cópia do banco por dia em `DATA_DIR/backups` (últimos 14 dias). O administrador do escritório também pode baixar uma cópia completa em **Empresas clientes → Baixar backup**.

Com Docker: `docker build -t escala . && docker run -p 3000:3000 -v escala-dados:/data escala`

**Backup:** copie a pasta `data/` (arquivo `escala.db`).

## Regras aplicadas

- Limite semanal pela data: 44h até 15/12/2026, 42h de 16/12/2026 a 15/12/2027 e 40h depois (art. 16); limite próprio menor nos Parâmetros.
- 2 repousos por semana (segunda a domingo) a partir de 16/12/2026, cada um com 24h somadas às 11h de interjornada (art. 4º).
- Com ACT/CCT de compensação: média mensal de repousos ≥ ⌈2 × dias do mês ÷ 7⌉ e no máximo 6 dias seguidos (art. 4º §3º e §4º).
- Domingos: comércio a cada 3 semanas (obrigatório); demais atividades a cada 4 (preferencial); empregadas a cada 15 dias (art. 5º).
- Feriado trabalhado: pagamento em dobro ou folga na semana (art. 5º §6º).
- Férias não podem começar nos 2 dias antes de feriado ou repouso (art. 4º §5º).
- Turno de revezamento: 6h salvo ACT/CCT (art. 7º). 12x36: excesso da média do mês vira extra (art. 8º).
- Hipersuficiente (art. 9º): sem controle de jornada, mantidos os 2 repousos.
- Divisores 220 / 210 / 200 para estimativas em R$ (art. 10); reflexo de 1/6 das extras no repouso (art. 11 §7º).
- Mais: intervalos (art. 71 e 611-A), 2h extras/dia, 11h entre jornadas, noturno 22h–5h com hora de 52min30s, menores de 18.

As validações são indicativas e não substituem análise jurídica nem a convenção coletiva da categoria.

## Testes

`npm test` roda 50 testes: 26 de regras de jornada, 20 de login, identidade do escritório, permissões, separação entre empresas, publicação e backup, e 4 de importação de planilha.

## Estrutura

```
server/          API (Express), banco SQLite embutido no Node, login e senha
src/lib/schedule-engine.ts   todas as regras de cálculo
src/routes/      telas (escala, funcionários, turnos, parâmetros, totais, alertas, usuários…)
```
