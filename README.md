# Cantinho Monteiro

Sistema profissional de encomendas do Cantinho Monteiro, reutilizável para outro negócio por configuração de loja, categorias, produtos e equipe.

## Arquitetura

- **Next.js App Router + TypeScript**, pronto para deploy na Vercel.
- **Neon PostgreSQL** como fonte principal de dados, acessado no servidor com `@neondatabase/serverless`.
- **Neon Managed Better Auth** (`@neon/auth`) para login individual.
- **Neon Object Storage** S3-compatível, path-style, para fotos de produtos.
- Cardápio público em `/`; gestão familiar em `/gestao`.
- APIs públicas mínimas (`/api/catalog`, `/api/orders`) e APIs de gestão protegidas por sessão + papel em `store_members`.
- Pedidos públicos validam produto/preço no banco, usam `Idempotency-Key`, rate limit básico e só abrem o WhatsApp depois de salvar.
- Importação/exportação de pedidos em JSON para owner/admin, com validação, limite de tamanho e idempotência por identificador externo.
- Schema multi-loja: `stores`, `store_members`, `categories`, `products`, `customers`, `orders`, `order_items` com snapshot, `payments`, `content_ideas`, `audit_logs` e `public_rate_limits`.

O fluxo antigo de gravar pedidos como JSON em repositório GitHub foi substituído. Os arquivos estáticos `index.html`, `gestao.html` e `api/receive-order.js` foram removidos porque `/`, `/gestao` e `/api/orders` assumiram essas funções.

> Importante: use um **projeto Neon separado** para o Cantinho Monteiro. Não reutilize o projeto/banco de outro sistema, como o da clínica.

## Variáveis de ambiente

Copie `.env.example` para `.env.local` no desenvolvimento e cadastre os mesmos nomes na Vercel. Nunca commite valores reais.

| Variável | Obrigatória | Uso |
| --- | --- | --- |
| `DATABASE_URL` | Sim | Conexão PostgreSQL do projeto Neon separado |
| `DEFAULT_STORE_SLUG` | Não | Loja atendida por este deploy; padrão `cantinho-monteiro` |
| `NEON_AUTH_BASE_URL` | Sim para gestão | URL do Managed Better Auth do mesmo projeto Neon |
| `NEON_AUTH_COOKIE_SECRET` | Sim para gestão | Segredo com 32+ caracteres; gere com `openssl rand -base64 32` |
| `BOOTSTRAP_ADMIN_EMAILS` | Recomendada | Emails separados por vírgula que viram `owner` no seed/primeiro login |
| `AWS_ACCESS_KEY_ID` | Para upload | Credencial do Neon Object Storage |
| `AWS_SECRET_ACCESS_KEY` | Para upload | Segredo do Neon Object Storage |
| `AWS_ENDPOINT_URL_S3` | Para upload | Endpoint S3 da branch/projeto Neon |
| `AWS_REGION` | Para upload | Região do Object Storage, por exemplo `us-east-1` |
| `NEON_STORAGE_BUCKET` | Não | Bucket público de fotos; padrão `product-photos` |
| `NEXT_PUBLIC_SITE_URL` | Não | URL pública usada como referência operacional |

Sem `DATABASE_URL`, a página inicial mostra uma prévia local com o seed de teste e avisa claramente; pedidos **não** são fingidos como salvos. Sem Auth configurado, `/gestao` mostra erro de configuração compreensível. Sem Object Storage, a gestão ainda aceita URL de foto e o upload retorna erro claro.

## Setup Neon

1. Crie um projeto Neon **novo e separado** para o Cantinho Monteiro, em região que suporte Auth e Object Storage.
2. Copie a connection string para `DATABASE_URL`.
3. Ative **Managed Better Auth** no projeto e copie a Auth URL para `NEON_AUTH_BASE_URL`.
4. Gere `NEON_AUTH_COOKIE_SECRET` com pelo menos 32 caracteres.
5. Ative **Object Storage**, crie um bucket público chamado `product-photos` (ou ajuste `NEON_STORAGE_BUCKET`) e copie `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_ENDPOINT_URL_S3` e `AWS_REGION`.
6. Defina `BOOTSTRAP_ADMIN_EMAILS` com o email real do primeiro administrador somente no ambiente local/Vercel, nunca no Git.
7. Rode migrations e seed:

```bash
npm install
npm run db:migrate
npm run db:seed
npm run dev
```

Migrations ficam em `db/migrations/` e são idempotentes. O seed é **não-destrutivo em execuções repetidas**: ele só cria a loja, as cinco categorias e os nove produtos de teste quando ainda não existem. Se já existirem, nome, preço, foto, ordem, ativação e configurações atuais são preservados; o seed de teste não sobrescreve dados reais editados na gestão. A única atualização repetida é o bootstrap de acesso: emails em `BOOTSTRAP_ADMIN_EMAILS` são garantidos como `owner` ativo.

## Setup Vercel

1. Importe este repositório como projeto Next.js.
2. Cadastre todas as variáveis acima em Production (e Preview, se for usar), usando o projeto Neon separado do Cantinho Monteiro.
3. Faça o deploy de produção. O comando `npm run build` roda `scripts/vercel-build.mjs`:
   - se `DATABASE_URL` existir **e** `VERCEL_ENV=production`, roda migrations e o seed não-destrutivo antes do `next build`; se essa preparação falhar, o build falha;
   - sem `DATABASE_URL` ou fora de production (local/Preview), roda apenas o `next build` e registra no log que o banco não foi preparado.
4. Abra `/` sem login e confira cardápio, fotos e pedido de teste.
5. Abra `/gestao`, crie a conta do email bootstrap e confirme que entra como proprietária/administrador.
6. Adicione Selma/família na aba **Loja e equipe** antes de enviar o link da gestão.

Não coloque `DATABASE_URL`, segredos Auth ou credenciais de storage em variáveis `NEXT_PUBLIC_*`. Para compilar só o Next.js localmente, sem qualquer preparação de banco, use `npm run build:next`.

## Acesso da Selma e da família

Criar conta sozinho **não** concede acesso. A autorização vem de `store_members`:

1. Proprietária/administrador abre `/gestao` → **Loja e equipe**.
2. Adiciona o email exato da pessoa e escolhe o papel:
   - `owner`: proprietária, acesso total e gestão de outras proprietárias.
   - `admin`: administrador, cardápio/loja/equipe/pedidos/conteúdo.
   - `staff`: equipe, pedidos e conteúdo; consulta cardápio/loja.
3. A pessoa abre `/gestao`, toca em **Criar conta** usando o mesmo email e uma senha própria.
4. Ao entrar, o sistema vincula o usuário Auth ao membro pelo email/user id.
5. Recuperação de senha fica em **Esqueci minha senha**; o link retorna para `/gestao?token=...`.

Ninguém precisa compartilhar senha nem login do Muse.

Primeiro login bootstrap: se a loja já foi criada pelo seed de produção e o email da conta está em `BOOTSTRAP_ADMIN_EMAILS`, o acesso funciona mesmo que `store_members` ainda não tenha esse usuário ou ainda não tenha o `auth_user_id` vinculado. Na primeira chamada autenticada da gestão, o sistema cria/atualiza esse membro como `owner` ativo e vincula o usuário Auth pelo email. Se a loja ainda não existir no banco, o seed precisa rodar antes; em produção isso acontece no build quando `DATABASE_URL` está configurada.

## Importação e exportação de pedidos

Na gestão, em **Loja e equipe → Backup e importação de pedidos**, usuários `owner`/`admin` podem:

- **Exportar pedidos (JSON):** baixa um backup dos pedidos atuais (não excluídos), com metadados de exportação e `orders[]` no mesmo formato aceito pela importação.
- **Importar pedidos:** envia um arquivo JSON de até 2 MB e mostra quantos foram importados, ignorados/duplicados e quantos tiveram erro, com mensagens por pedido.

A API protegida é `/api/admin/orders/transfer` (`GET` exporta, `POST` importa) e exige papel `admin` ou superior; `staff` não acessa. Importação/exportação geram registro em `audit_logs` apenas com contagens, sem dados pessoais no log.

Também é possível importar por linha de comando. Coloque o JSON local em `data/import/` (ignorado pelo Git) e rode:

```bash
npm run db:import-orders -- data/import/pedidos.json
```

Formatos aceitos: array de pedidos ou `{ "orders": [...] }`. Campos principais:

```json
[
  {
    "id": "identificador-externo-unico",
    "customerName": "Nome",
    "customerPhone": "11999999999",
    "deliveryDate": "2026-12-20",
    "deliveryTime": "12:00",
    "deliveryType": "retirada",
    "address": "",
    "notes": "",
    "status": "recebido",
    "paymentStatus": "pendente",
    "items": [
      { "name": "Produto", "quantity": 1, "unitPriceCents": 6500 }
    ]
  }
]
```

Também são aceitos nomes do formato antigo (`nome`, `telefone`, `data`, `horario`, `tipo`, `endereco`, `observacoes`, `itens`, `quantidade`, `preco`) e `source_file` como identificador externo. A validação limita o arquivo a 2 MB, 1.000 pedidos e 50 itens por pedido; confere data/horário, telefone quando informado, status, pagamento, quantidades, preços e total declarado quando presente. Pedidos inválidos entram na contagem de erros sem impedir a importação dos válidos.

A importação é idempotente por `source_external_id` (e também reconhece o `id` de um backup exportado deste sistema); rodar de novo não duplica pedidos já importados. Não commite esse arquivo: ele pode conter telefones e endereços. Arquivos `cantinho-pedidos-*.json`, `data/import/` e `data/export/` estão no `.gitignore` como proteção adicional, mas isso não substitui guardar o backup em local seguro.

## Operação

- **Pedidos:** busca, filtro por status, lembretes de hoje/amanhã/atrasados/pagamentos, novo pedido manual, mudança de status/pagamento, edição da data/horário programados e da data/hora reais da entrega, e mensagens WhatsApp prontas.
- **Cardápio:** CRUD de produtos, ativar/desativar, foto por upload ou URL, zoom ao tocar na foto e edição da descrição no próprio card.
- **Finanças:** receita entregue da semana/mês, pendências, ticket médio e itens mais pedidos.
- **Conteúdo (estúdio premium):** artes para Story Instagram (1080×1920), Post Instagram (1080×1350), Status WhatsApp (1080×1920) e Mensagem WhatsApp (1080×1080), com 3 templates da marca, prévia fiel no celular, zoom ao tocar na foto, edição de chamada/descrição/legenda/CTA/agendamento no próprio card, botão **Padronizar legenda**, geração da semana misturando os formatos e exportação da arte em JPEG de alta qualidade (1,5×) no navegador para compartilhar (Web Share) ou baixar e publicar no Instagram/WhatsApp. O enquadramento padrão é automático: foto horizontal em formato vertical aparece inteira sobre fundo desfocado da própria foto, sem zoom forçado; também há **Mostrar inteira**, **Preencher**, zoom, posição horizontal/vertical e **Centralizar**, persistidos por conteúdo. Não há publicação automática: o compartilhar/baixar deixa tudo pronto e a pessoa publica no app.
- **Loja e equipe:** configurações, links público/gestão, membros/papéis e, para owner/admin, backup/importação de pedidos em JSON.

Legendas e mensagens seguem um padrão profissional: abertura clara, descrição curta, detalhes sem duplicação, chamada para encomenda, assinatura consistente e hashtags separadas. Mensagens de status/pagamento são curtas e específicas para cada momento, sem repetir itens, total e pagamento quando não são necessários. A mensagem de entregue usa `delivered_at` (data/hora reais, editáveis na gestão), nunca a data programada quando a entrega foi antecipada ou atrasada. As mensagens abrem o WhatsApp com texto pronto; uma pessoa ainda toca em enviar. Não há chave Pix cadastrada no código e nenhuma deve ser inventada. Quando a chave real for definida, ela deve entrar como configuração da loja/mensagens com cuidado de privacidade, especialmente se for CPF.

## Backup e exportação

O plano gratuito do Neon tem limites e janela de restauração curta; não trate isso como backup completo.

Rotina recomendada:

1. Exportação periódica dos pedidos pela gestão (**Loja e equipe → Exportar pedidos**) para local seguro fora do Git.
2. Exportação lógica periódica do banco completo com `pg_dump "$DATABASE_URL"` para local seguro fora do Git; o JSON de pedidos não substitui backup de produtos, membros, configurações e conteúdo.
3. Exportação/cópia das fotos do bucket de Object Storage.
4. Teste de restauração em um projeto/branch separado antes de precisar dele.
5. Antes de migrations relevantes, crie branch/snapshot no Neon quando disponível.

Nunca guarde dump com dados de clientes no repositório.

## Limites gratuitos e evolução

Na data da implementação, o desenho foi pensado para caber no uso gratuito inicial: um projeto Neon separado, banco pequeno de pedidos/produtos, Auth para poucas pessoas da família e fotos otimizadas no Object Storage. Limites mudam; confira a página oficial do Neon antes de prometer custo zero permanente.

Pontos de atenção:

- Fotos grandes consomem storage/egress; mantenha uploads otimizados e abaixo de 5 MB.
- Se o volume crescer, o primeiro upgrade provável é banco/backup, não reescrever o sistema.
- Para vender para outro negócio, crie outro projeto Neon/Vercel ou evolua o roteamento para múltiplas lojas por domínio; o schema já separa dados por `store_id`.

## Desenvolvimento e validação

```bash
npm install
npm run typecheck
npm run lint
npm test
npm run build
```

O build local não exige segredos reais: sem `DATABASE_URL`, ou com `VERCEL_ENV` diferente de `production`, ele apenas compila o Next.js. Testes cobrem telefone, validação de pedido, mensagens, seed não-destrutivo, decisão de preparação do banco no build, bootstrap e importação idempotente de pedidos. Validação completa de login, upload e gravação exige um projeto Neon real configurado por variáveis de ambiente.
