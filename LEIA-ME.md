# Vistoria de Entrega FGR (app de exemplo do workshop)

Checklist da vistoria de entrega da unidade, para usar no celular durante a visita com o cliente.

- **Dados da vistoria:** empreendimento, unidade, cliente, data e vistoriador.
- **Checklist por cômodo:** cada item fica OK, Pendência (com a descrição) ou N/A, com contagem por cômodo e barra de progresso.
- **Pendências:**
  - lista montada sozinha;
  - **Copiar resumo** gera o texto para WhatsApp ou e-mail;
  - **Imprimir / PDF** gera o relatório com as linhas de assinatura.
- **Onde ficam os dados:** só no aparelho (localStorage). Não tem login, banco nem chave, e nada sai do celular.

O Dockerfile e o nginx são os mesmos do modelo do guia.

```
Dockerfile      nginx:alpine servindo site/ na porta 80
nginx.conf      cabeçalhos de segurança do modelo
site/app.js     cômodos e itens no topo: "MUDE AQUI AO VIVO"
```

## Roteiro ao vivo (~8 min)

1. **Código** (1 min): abrir `site/app.js` e mostrar a lista `COMODOS`.
2. **Coolify** (3 min):
   - novo recurso → Application → Public Repository → `https://github.com/reidnxr/app-exemplo`, branch `main`;
   - Build Pack: **Dockerfile**, Port: **80**;
   - domínio `https://<nome>.hydra.fgr.com.br` → Deploy.
3. **Usar no celular** (2 min): marcar uns itens, criar uma pendência e tocar em **Copiar resumo**.
4. **Mudança ao vivo** (2 min):
   - pedir à plateia um item que falta (ex.: "Ar-condicionado" no Quarto 2) e acrescentar em `COMODOS`;
   - trocar `VERSAO` para `'v2'`, depois commit e push;
   - redeploy;
   - o rodapé passa a mostrar `v2` e o item novo aparece.

## Próximo passo (fora da demo)

Para guardar as vistorias no banco, com histórico e login Microsoft, siga os modelos do Guia Iniciante FGR:
- `01-banco-modelo.sql`, com uma tabela `vistorias` e outra `pendencias`;
- `02-arquivos-opcional.sql`, para as fotos das pendências.

Não é para a demo: antes de usar com cliente de verdade, combine com a área de Entrega.
