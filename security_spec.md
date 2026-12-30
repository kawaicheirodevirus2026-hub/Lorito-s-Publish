# Especificação de Segurança — Lorito's Falha Direto

## 1. Invariantes de Dados

1. Toda obra em `/books/{bookId}` pertence a um único `ownerId` igual ao `request.auth.uid` do criador; `ownerId` e `createdAt` são imutáveis após a criação.
2. Capítulos em `/books/{bookId}/chapters/{chapterId}` só podem ser criados, editados ou excluídos pelo `ownerId` do livro pai, validado via `get()`.
3. Capítulos não marcados como `isSample == true` nunca são legíveis por visitantes não-proprietários; somente amostras de obras `status == 'publicado'` podem ser lidas na vitrine pública.
4. Dados privados de contato comercial e notas de gateway ficam isolados em `/stores/{ownerId}/private/{docId}`, legíveis e graváveis exclusivamente pelo proprietário.
5. Pedidos em `/orders/{orderId}` só podem ser criados para obras `status == 'publicado'`, nascem obrigatoriamente com `status == 'aguardando_pagamento'`, e só podem ser lidos por `buyerId` ou `sellerId`.
6. Todo timestamp (`createdAt`, `updatedAt`) deve corresponder exatamente a `request.time`.

## 2. Payloads Maliciosos ("Dirty Dozen")

1. **Identity Spoofing em Livro**: `create /books/b1` com `ownerId: "vitima"` diferente de `request.auth.uid` -> `PERMISSION_DENIED`.
2. **Shadow Field em Livro**: `create /books/b1` incluindo campo fantasma `isAdmin: true` -> `PERMISSION_DENIED`.
3. **ID Poisoning**: `create /books/id_com_mais_de_128_chars_ou_simbolos$$$` -> `PERMISSION_DENIED`.
4. **Update de Owner Imutável**: `update /books/b1` alterando `ownerId` -> `PERMISSION_DENIED`.
5. **Email Não Verificado**: `create /books/b1` com `email_verified: false` -> `PERMISSION_DENIED`.
6. **Leitura de Rascunho Alheio**: `get /books/b_rascunho` por usuário diferente de `ownerId` -> `PERMISSION_DENIED`.
7. **Listagem Sem Filtro**: `list /books` sem filtrar `status == 'publicado'` ou `ownerId == uid` -> `PERMISSION_DENIED`.
8. **Capítulo Órfão / Invasão**: `create /books/b_outro/chapters/c1` por não-proprietário -> `PERMISSION_DENIED`.
9. **Blob Base64 em Áudio**: `create /books/b1/chapters/c1` com `audioUrl` maior que 2000 caracteres -> `PERMISSION_DENIED`.
10. **PII Leak em Loja Privada**: `get /stores/autor1/private/config` por outro usuário -> `PERMISSION_DENIED`.
11. **State Shortcutting em Pedido**: `create /orders/o1` já com `status: "pago"` -> `PERMISSION_DENIED`.
12. **Value Poisoning em Pedido**: `update /orders/o1` com `status: "pago"` pelo comprador ou com `unitPrice: "grátis"` -> `PERMISSION_DENIED`.

## 3. Verificação Lógica (Regras)

Todas as 12 violações acima são bloqueadas pelas portas `isVerified()`, `isValidId()`, `isValidBook()`, `isValidChapter()`, `isValidStorePublic()`, `isValidStorePrivate()`, `isValidOrder()`, `affectedKeys().hasOnly(...)` e comparações de `request.time`.
