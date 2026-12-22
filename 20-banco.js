/* Banco de dados em um único Excel no GitHub (dados/vistorias.xlsx) e tela do ADM */
const DB_PATH = 'contents/vistorias.xlsx';

async function ghFetch(path, options = {}) {
  const token = localStorage.getItem(GH_TOKEN_KEY);
  if (!token) throw new Error('SEM_CHAVE_DE_ACESSO');
  const res = await fetch(`${DEFAULT_URL}/${path}`, { ...options, cache: 'no-store',
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' } });
  if (res.status === 401) localStorage.removeItem(GH_TOKEN_KEY);
  return res;
}

async function lerBanco() {
  const meta = await ghFetch(DB_PATH);
  if (meta.status === 404) {
    // confirma que o repositório existe e a chave o enxerga
    const repo = await ghFetch('git/refs');
    if (!repo.ok) throw new Error(`Repositório inacessível (GitHub ${repo.status})`);
    return { sha: undefined, wb: XLSX.utils.book_new() };
  }
  if (!meta.ok) throw new Error(`GitHub ${meta.status}`);
  const { sha } = await meta.json();
  const blob = await ghFetch(`git/blobs/${sha}`); // funciona também acima de 1 MB
  if (!blob.ok) throw new Error(`GitHub ${blob.status}`);
  const { content } = await blob.json();
  return { sha, wb: XLSX.read(content.replace(/\s/g, ''), { type: 'base64' }) };
}

const linhasDaAba = (wb, nome) => wb.Sheets[nome]
  ? XLSX.utils.sheet_to_json(wb.Sheets[nome], { header: 1, defval: '' }) : [];

function acrescentar(wb, nome, cabecalho, novas, envioId) {
  if (!novas || !novas.length) return false;
  const atuais = linhasDaAba(wb, nome);
  if (atuais.some(r => r[cabecalho.length] === envioId)) return false; // já gravado
  if (!atuais.length) atuais.push([...cabecalho, 'EnvioID']);
  const ws = XLSX.utils.aoa_to_sheet(atuais.concat(novas.map(l => [...l.map(v => String(v ?? '')), envioId])));
  if (!wb.Sheets[nome]) wb.SheetNames.push(nome);
  wb.Sheets[nome] = ws;
  return true;
}

// Se outro celular gravar no meio do caminho, o GitHub recusa: relê e tenta de novo
async function gravarNoBanco(p) {
  for (let tentativa = 1; tentativa <= 8; tentativa++) {
    const { sha, wb } = await lerBanco();
    const a = acrescentar(wb, 'Checklist', p.headers, p.rows, p.envioId);
    const b = acrescentar(wb, 'Impressoras', p.printerHeaders, p.printerRows, p.envioId);
    if (!a && !b) return { status: 'OK' };
    const res = await ghFetch(DB_PATH, { method: 'PUT', body: JSON.stringify({
      message: `Vistoria ${p.summary?.loja || ''} ${p.summary?.data || ''}`,
      content: XLSX.write(wb, { bookType: 'xlsx', type: 'base64', compression: true }),
      sha }) });
    if (res.ok) return { status: 'OK' };
    if (res.status !== 409 && res.status !== 422) throw new Error(`GitHub ${res.status}`);
    await new Promise(r => setTimeout(r, tentativa * 700 + Math.random() * 800));
  }
  throw new Error('PLANILHA_OCUPADA');
}

async function abrirBanco() {
  if (!State.user.isAdmin) return;
  ensureGitHubToken();
  const tela = document.createElement('div');
  tela.style.cssText = 'position:fixed;inset:0;z-index:10000;overflow:auto;background:#fff;color:#111;padding:calc(env(safe-area-inset-top,0px) + 12px) 12px 24px;font-size:14px';
  const el = (tag, texto, css) => {
    const n = document.createElement(tag);
    n.textContent = texto || ''; if (css) n.style.cssText = css;
    return n;
  };
  const estiloBotao = 'padding:10px 14px;margin:0 8px 8px 0;border:1px solid #1a56db;border-radius:8px;background:#fff;color:#1a56db';
  const fechar = el('button', 'Fechar', estiloBotao), baixar = el('button', 'Baixar Excel', estiloBotao);
  const busca = el('input', '', 'width:100%;box-sizing:border-box;padding:10px;margin:8px 0;border:1px solid #ccc;border-radius:8px;background:#fff;color:#111');
  busca.placeholder = 'Buscar loja, data ou responsável';
  const resumo = el('p', 'Carregando…'), lista = el('div');
  tela.append(el('h2', 'Banco de vistorias'), fechar, baixar, busca, resumo, lista);
  document.body.appendChild(tela);
  fechar.onclick = () => tela.remove();
  try {
    const { wb } = await lerBanco();
    baixar.onclick = () => XLSX.writeFile(wb, 'vistorias.xlsx');
    const grupos = new Map();
    for (const nome of ['Checklist', 'Impressoras']) {
      for (const r of linhasDaAba(wb, nome).slice(1)) {
        const id = r[r.length - 1];
        if (!grupos.has(id)) grupos.set(id, { loja: r[0], data: r[1], resp: r[2], itens: [] });
        grupos.get(id).itens.push(nome === 'Checklist'
          ? { texto: `${r[4]} · ${r[5]}: ${r[6]} ${r[8]}`, status: r[6] }
          : { texto: `Impressora ${r[4]} (${r[5]}): ${r[9]} ${r[10]}`, status: r[9] });
      }
    }
    const todas = [...grupos.values()].reverse();
    const mostrar = () => {
      const q = busca.value.toLowerCase();
      const achadas = todas.filter(v => `${v.loja} ${v.data} ${v.resp}`.toLowerCase().includes(q));
      resumo.textContent = `${achadas.length} vistoria(s)`;
      lista.replaceChildren(...achadas.map(v => {
        const d = el('details', '', 'border:1px solid #ddd;border-radius:8px;padding:10px;margin-bottom:8px');
        const crit = v.itens.filter(i => i.status === 'crit').length;
        d.append(el('summary', `${v.loja || 'Sem loja'} · ${v.data} · ${v.resp} · ${crit} crítico(s)`));
        v.itens.forEach(i => d.append(el('div', i.texto, 'padding:4px 0;border-top:1px solid #eee')));
        return d;
      }));
    };
    busca.oninput = mostrar;
    mostrar();
  } catch (e) { resumo.textContent = `Não foi possível abrir o banco: ${e.message}`; }
}
