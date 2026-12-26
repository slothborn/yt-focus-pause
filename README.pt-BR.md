# YT Focus Pause

[English](README.md) · [Instalação](#instalação) · [Configurações](#configurações) · [Relatar um problema](https://github.com/slothborn/yt-focus-pause/issues)

Está acompanhando um tutorial no YouTube? Quando você muda para o editor, o vídeo pausa. Ao voltar para a aba, ele continua de onde parou. Se você pausou o vídeo manualmente, ele espera até você dar o play.

A extensão funciona no [YouTube](https://www.youtube.com/) para computador, inclusive em Shorts e transmissões ao vivo. Vídeos incorporados em outros sites e prévias exibidas ao passar o mouse ficam de fora. O painel e as dicas da barra de ferramentas estão disponíveis em português do Brasil e inglês.

![Painel do YT Focus Pause com as opções de pausa e retomada](store/pt-BR/focus.png)

## Instalação

Baixe e extraia o [ZIP do código-fonte](https://github.com/slothborn/yt-focus-pause/archive/refs/heads/main.zip) ou clone este repositório. Instale o [Bun](https://bun.sh/) e execute o comando abaixo na pasta do projeto. Não há dependências do npm.

```sh
bun run build
```

### Chrome, Brave, Edge e outros navegadores baseados no Chromium

1. Acesse `chrome://extensions` ou a página de extensões do navegador e ative o **Modo do desenvolvedor**.
2. Clique em **Carregar sem compactação** e selecione a pasta `dist/chromium`. Mantenha essa pasta no mesmo lugar.
3. Fixe o ícone da extensão na barra de ferramentas e recarregue as abas do YouTube.

### Firefox e Zen

1. No Firefox 140 ou mais recente, ou em uma versão compatível do Zen, acesse `about:debugging#/runtime/this-firefox`.
2. Clique em **Carregar extensão temporária** e selecione `dist/firefox/manifest.json`.
3. Permita o acesso ao YouTube, se solicitado. Fixe o ícone e recarregue as abas do YouTube.

A instalação temporária dura até você reiniciar o navegador. A instalação permanente no Firefox padrão exige uma versão assinada pela Mozilla.

## Como usar

1. **Inicie um vídeo.** A pausa automática já vem ativada. Troque de aba, janela ou área de trabalho para pausar.
2. **Volte ao vídeo.** A reprodução continua quando a aba está visível e a janela está em foco. Se você pausou o vídeo manualmente, clique nele para continuar.
3. **Abra o painel** pelo ícone da extensão. Use **Alt+Shift+Y** ou a opção **Pausa automática** para ativar ou desativar a extensão em todas as abas do YouTube sem perder suas preferências.

### Ouvir música ou um podcast em segundo plano

Abra o vídeo e ative **Manter este vídeo tocando**. Se abrir o painel pausou a reprodução, ativar a exceção retoma o vídeo. O indicador **BG** identifica a exceção, que vale só para aquele vídeo naquela aba.

A exceção termina ao desativá-la, mudar de vídeo, recarregar ou sair da página ou fechar a aba. Ela não se estende ao próximo vídeo da playlist. O indicador **BG** tem prioridade sobre **OFF**.

### Assistir em uma segunda janela

Mantenha **Trocar de aba** ativado e desative **Trocar de janela ou área de trabalho**. Assim você pode trabalhar em outra janela enquanto assiste. Se selecionar outra aba na janela do vídeo, a reprodução pausa.

### Reproduzir e pausar na hora

Ative **Reproduzir e pausar na hora** para iniciar ou pausar a reprodução assim que clicar no vídeo principal ou no Short ativo. O ícone aparece imediatamente no centro e desaparece aos poucos. Essa opção vem desativada.

Ao usar **K** ou a **barra de espaço**, o YouTube ainda decide quando exibir o ícone. A extensão pula a transição de entrada assim que a animação começa. Isso também vale para as teclas de mídia quando a página recebe o comando.

O clique duplo continua ativando a tela cheia. A barra de controles, os anúncios, as prévias, os vídeos incorporados e os Shorts inativos mantêm o comportamento normal.

## Configurações

Todas as opções vêm ativadas, exceto **Reproduzir e pausar na hora**. As alterações entram em vigor na hora e ficam salvas no perfil do navegador.

| Opção | Quando ativada |
| --- | --- |
| Trocar de aba | Pausa ao selecionar outra aba da mesma janela. |
| Trocar de janela ou área de trabalho | Pausa ao mudar de aplicativo ou área de trabalho ou minimizar a janela. |
| Retomar automaticamente | Retoma o vídeo ao voltar. Desative para dar o play manualmente. |
| Manter pausas manuais | Mantém o vídeo pausado se você o pausou. Desative para permitir a retomada automática nesse caso. |
| Proteger o primeiro clique | Evita que o clique de retorno pause um vídeo que acabou de ser retomado. Se você pausou o vídeo, clicar nele dá o play normalmente. |
| Reproduzir e pausar na hora | Remove o atraso de reprodução e pausa do YouTube no player principal e nos Shorts ativos. O ícone central aparece imediatamente e desaparece. Desativada por padrão. |
| Mostrar indicadores no ícone | Mostra **BG** para a exceção e **OFF** quando a pausa automática está desativada. |
| Atalho de teclado | Permite alternar a pausa automática pelo teclado. |

Para alterar o atalho no Chromium, acesse `chrome://extensions/shortcuts`. No Firefox ou Zen, acesse `about:addons`, clique na engrenagem e escolha a opção de gerenciar atalhos de extensões.

## Se algo não funcionar

Recarregue a aba e confira a permissão de acesso ao YouTube, a pausa automática e o indicador **BG**. Se o navegador bloquear a retomada automática, clique no vídeo para continuar.

Se o play ou a pausa ainda parecerem atrasados, ative **Reproduzir e pausar na hora** no painel e recarregue a aba. Anúncios, prévias e vídeos incorporados mantêm o comportamento do YouTube.

## Privacidade

A extensão salva as configurações localmente e solicita acesso apenas a `https://www.youtube.com/*`. O estado do vídeo e as exceções ficam na memória. A extensão não faz requisições de rede nem registra histórico. Consulte a [política de privacidade](site/index.html) ou fale com [Slothborn](mailto:slothborn@proton.me).

Consulte também as [instruções de desenvolvimento](README.md#development) e a [licença MIT](LICENSE). O YT Focus Pause é um projeto independente, sem vínculo com o YouTube ou o Google.
