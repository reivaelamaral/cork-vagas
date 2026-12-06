# Radar de Vagas · Cork

Painel simples feito para encontrar vagas em Cork onde você realmente consiga trabalhar (Cleaner, Lavador de Pratos / Kitchen Porter, Housekeeper, Estoque / Warehouse e Lavanderia), com foco em horários **Part-time** ou **Flexíveis**.

## O que ele faz por você

1. **Busca todo dia em vários sites da Irlanda** e junta tudo num lugar só.
2. **Apaga vagas repetidas**: se a mesma empresa postou a mesma vaga em dois sites diferentes, ela aparece uma vez só (mostrando os links dos dois sites).
3. **Indica qual dos seus 5 currículos usar** (CV 01 até CV 05).
4. **Dá sinais de alerta antes de você perder tempo**: avisa quando a vaga pede carro próprio, inglês muito avançado, muita experiência ou curso rápido (como *Manual Handling*).
5. **Guarda o que você já fez**: você marca o que já enviou currículo, o que salvou para depois e o que quer esconder.

## Como usar no seu Mac

1. Abra o Terminal dentro desta pasta (`cork-vagas`).
2. Rode:
   ```bash
   npm start
   ```
3. Abra no navegador: `http://127.0.0.1:3456`
4. Clique em **"Buscar vagas agora"** sempre que quiser atualizar na hora.

## Como deixar no celular atualizando sozinho todo dia (de graça)

1. Crie um repositório no seu GitHub (pode ser público) e envie esta pasta para lá.
2. No GitHub, vá em **Settings → Pages** e ative a publicação da pasta principal (`main` / `root`).
3. Em **Settings → Actions → General**, permita leitura e escrita para o robô salvar as vagas novas todo dia às **07h30** da manhã.
4. Abra o link do GitHub Pages no celular e clique em **"Adicionar à Tela de Início"** para usar como aplicativo!

## Opcional: ligar ainda mais sites de graça (sem cartão)

O painel já funciona direto sem precisar de nenhuma conta. Se quiser que ele procure em ainda mais sites irlandeses:

- **Adzuna:** Crie uma conta grátis em `https://developer.adzuna.com/` e pegue seu `App ID` e `App Key`.
- **Jooble:** Peça sua chave gratuita em `https://jooble.org/api/about`.

No Mac, copie `.env.example` para `.env` e cole essas chaves lá. No GitHub, adicione em **Settings → Secrets and variables → Actions**.
