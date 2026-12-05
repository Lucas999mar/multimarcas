# Passo a Passo: Configurando o Banco de Dados da Multimarcas no Supabase

Para garantir que o seu novo projeto **Multimarcas** funcione perfeitamente com um banco de dados independente e isolado (sem interferir no HitCell), siga os passos abaixo:

## 1. Crie um novo projeto no Supabase
1. Acesse [Supabase](https://supabase.com/dashboard) e faça login.
2. Clique em **"New Project"**.
3. Escolha a sua organização, dê o nome de **"Multimarcas"**, gere uma senha forte para o banco de dados e selecione a região (ex: São Paulo).
4. Aguarde o banco de dados ser totalmente configurado (pode levar alguns minutos).

## 2. Execute os Scripts SQL
No dashboard do Supabase (do novo projeto Multimarcas), vá no menu esquerdo e clique em **SQL Editor**. Você vai criar uma nova query e executar os seguintes passos, na ordem:

### Passo A: Criar as Tabelas (Estrutura)
1. Abra o arquivo `supabase_schema.sql` na pasta do seu projeto.
2. Copie todo o conteúdo, cole na janela de query do Supabase e clique em **Run**. Isso criará todas as tabelas (sem comprometer a estrutura original que o código espera).

### Passo B: Desbloquear as Permissões 
1. Abra o arquivo `unlock_access.sql` na pasta do seu projeto.
2. Copie todo o conteúdo, cole numa nova aba de query no Supabase e clique em **Run**. Isso desativa políticas rígidas temporariamente, permitindo a comunicação livre com o nosso frontend da mesma forma que o IndexedDB funcionava na versão antiga.

### Passo C: Inserir Dados Iniciais (Moda Masculina)
1. Abra o arquivo `initial_data.sql` na pasta do seu projeto.
2. Copie todo o conteúdo, cole numa nova aba de query no Supabase e clique em **Run**. Isso vai popular o banco com as configurações da loja, categorias de roupas (Camisas, Calças, etc.), Banners e usuário Administrador padrão.

## 3. Conecte sua Aplicação ao Novo Banco
1. No menu lateral do Supabase, clique em **Project Settings** (o ícone de engrenagem) e depois em **API**.
2. Copie o **Project URL** e a **anon public API key**.
3. No arquivo `.env` da sua pasta `multimarcas`, atualize estas variáveis:
   ```env
   VITE_SUPABASE_URL=cole-a-url-aqui
   VITE_SUPABASE_ANON_KEY=cole-a-chave-aqui
   ```
4. Se você for fazer deploy na Vercel, certifique-se de adicionar estas duas novas chaves como **Environment Variables** (Variáveis de Ambiente) nas configurações lá dentro do painel da Vercel para que a loja Multimarcas acesse o banco recém-criado.

Pronto! Com esses passos, o Multimarcas tem sua base isolada sem quebrar os painéis e páginas já construídos e totalmente preparado para a identidade de loja de roupas.
