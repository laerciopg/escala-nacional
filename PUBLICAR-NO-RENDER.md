# Como colocar o Escala Nacional na internet (Render)

Tempo: cerca de 30 minutos. Custo: cerca de **US$ 7,25 por mês** (plano Starter de US$ 7 + disco de 1 GB a US$ 0,25), cobrados no cartão de crédito internacional.

Você vai precisar de:
- um e-mail do escritório;
- um cartão de crédito internacional;
- este projeto descompactado (a pasta `escala-nacional`).

---

## Passo 1 · Guardar o código no GitHub

O Render publica o sistema a partir de um repositório no GitHub.

1. Crie uma conta em **https://github.com** com o e-mail do escritório.
2. No canto superior direito, clique em **+** e depois em **New repository**.
3. Em **Repository name**, digite `escala-nacional`.
4. Marque **Private**. Isso é importante: o código fica visível só para vocês.
5. Clique em **Create repository**.
6. Na página seguinte, clique no link **uploading an existing file**.
7. Abra a pasta `escala-nacional` no seu computador, selecione **tudo o que está dentro dela** e arraste para a página do GitHub.
   - Não arraste a pasta em si, só o conteúdo. O arquivo `package.json` precisa ficar na raiz do repositório.
   - Se existir uma pasta `node_modules`, não envie essa pasta.
8. Clique em **Commit changes** e espere o envio terminar.

## Passo 2 · Criar o serviço no Render

1. Crie uma conta em **https://render.com**. Use a opção **GitHub** para entrar, assim as contas já ficam ligadas.
2. No painel, clique em **New +** e depois em **Blueprint**.
3. Autorize o Render a ver o repositório `escala-nacional` e selecione esse repositório.
4. O Render lê o arquivo `render.yaml` e mostra o que vai criar: **escala-nacional** (web service, Starter) com o disco **dados** de 1 GB.
5. Clique em **Apply** (ou **Deploy Blueprint**). Se o Render pedir, cadastre o cartão.
6. Aguarde de 3 a 5 minutos, até o status ficar **Live**.

## Passo 3 · Primeiro acesso

1. No Render, abra o serviço **escala-nacional**. No topo aparece o endereço, algo como `https://escala-nacional-xxxx.onrender.com`.
2. No menu da esquerda, clique em **Environment** e copie o valor de **SETUP_TOKEN**.
3. Abra o endereço do sistema. A tela pede o **Código de instalação**: cole o SETUP_TOKEN e crie a conta do administrador do escritório.
   - O código existe para que ninguém crie o administrador antes de você. Depois do primeiro acesso, ele deixa de ser pedido.
4. Cadastre as empresas em **Empresas clientes** e os logins em **Usuários e acessos**.

## Passo 4 · Endereço próprio (opcional, recomendado)

Exemplo: `escala.seuescritorio.com.br`.

1. No Render, abra o serviço, vá em **Settings → Custom Domains** e clique em **Add Custom Domain**. Digite `escala.seuescritorio.com.br`.
2. O Render mostra um registro **CNAME**. Peça a quem cuida do domínio do escritório (Registro.br, GoDaddy, Hostgator ou outro) para criar esse CNAME apontando para o endereço `onrender.com`.
3. Em alguns minutos ou horas, o Render confirma o domínio e ativa o HTTPS sozinho, sem custo.

## Backups: três camadas

| Camada | O que é | Como recuperar |
|---|---|---|
| Cópia diária do sistema | Todo dia, o sistema grava uma cópia em `/var/data/backups` e guarda os últimos 14 dias | Peça ajuda técnica para restaurar o arquivo |
| Snapshot do Render | O Render fotografa o disco uma vez por dia e guarda por 7 dias | Serviço → **Disks** → escolher o snapshot. Os dados posteriores ao snapshot se perdem |
| **Baixar backup** | Botão na tela **Empresas clientes**, que gera uma cópia completa na hora | Guarde o arquivo fora do Render (Drive, OneDrive, servidor do escritório) |

**Recomendação:** clique em **Baixar backup** uma vez por semana e guarde o arquivo em outro lugar. Se a conta do Render tiver algum problema, essa cópia é a garantia de vocês.

## Atualizar o sistema

Quando eu (ou outra pessoa) fizer melhorias, envie os arquivos alterados para o GitHub, do mesmo jeito do Passo 1, e clique em **Commit changes**. O Render publica a nova versão sozinho.

O sistema fica fora do ar por alguns segundos durante cada atualização. Prefira atualizar fora do horário comercial.

## Se algo der errado

- **Status "Failed" no Render:** abra **Logs** no serviço e copie as últimas linhas. Com essas linhas dá para descobrir o que aconteceu.
- **Esqueceu a senha do administrador:** no Render, abra **Shell** e rode
  `npm run redefinir-senha -- email@escritorio.com NovaSenha123`
  (o Shell está disponível nos planos pagos).
- **Lentidão com muitos clientes:** em **Settings → Instance Type**, mude para **Standard** (2 GB de RAM, US$ 25/mês). Os dados não se perdem.

## Limites desta configuração

- Roda em um único servidor, porque o banco fica no disco dele. Isso aguenta tranquilamente dezenas de empresas e centenas de usuários.
- Os servidores ficam nos EUA (Virgínia). Se o escritório precisar manter os dados no Brasil por política interna ou de LGPD, a alternativa é uma VPS em São Paulo.
