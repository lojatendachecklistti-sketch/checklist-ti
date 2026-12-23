/* Contador e verificação periódica. A configuração é lida do index.html (única fonte). */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var fim = NaN; // NaN = sem data configurada

  function doisDigitos(n) { return String(n).padStart(2, '0'); }

  function desenhar() {
    var resta = Math.floor((fim - Date.now()) / 1000);
    var contando = resta > 0; // falso também quando fim é NaN ou já passou
    $('digitos').hidden = !contando;
    $('breve').hidden = contando;
    if (!contando) return;
    $('d').textContent = doisDigitos(Math.floor(resta / 86400));
    $('h').textContent = doisDigitos(Math.floor(resta / 3600) % 24);
    $('m').textContent = doisDigitos(Math.floor(resta / 60) % 60);
    $('s').textContent = doisDigitos(resta % 60);
  }

  /* URL fixa de propósito: o service worker guarda só uma cópia e a atualiza a cada consulta. */
  function verificar() {
    fetch('index.html?verificar', { cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.text(); })
      .then(function (html) {
        var bloco = html.split('MANUTENCAO:INICIO')[1];
        bloco = bloco ? bloco.split('MANUTENCAO:FIM')[0] : '';
        // Manutenção desligada (ou bloco removido): volta para o sistema
        if (!/\bativa:\s*true\b/.test(bloco)) { location.replace('./'); return; }
        var data = bloco.match(/\bretorno:\s*'([^']*)'/);
        fim = data && data[1] ? Date.parse(data[1]) : NaN;
        desenhar();
      })
      .catch(function () { /* sem rede: mantém a tela como está */ });
  }

  verificar();
  setTimeout(verificar, 3000); // a 1ª resposta pode vir do cache
  setInterval(verificar, 30000);
  setInterval(desenhar, 1000);
})();
