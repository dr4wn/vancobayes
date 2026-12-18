import { loadPyodide, version } from 'pyodide';

// shortcut: runtime and wheels (~25 MB) from jsdelivr, not self-hosted; demo breaks if the cdn is down or blocked
export const PYODIDE_CDN = `https://cdn.jsdelivr.net/pyodide/v${version}/full/`;

// repo python sources as text, written into pyodide's fs so engine and api checks run unchanged
const SOURCES = import.meta.glob<string>(['../../../vancobayes/*.{py,json}', '../../../api/{__init__,core,samples,schemas}.py'], {
  query: '?raw',
  import: 'default',
  eager: true,
});

export type Reply = { status: number; body: string };

// indexURL omitted under node: npm package dir, packages fetched from the cdn and cached there
// setup: python run before the engine is imported (tests only)
export async function startEngine(indexURL?: string, setup = ''): Promise<(path: string, body?: string) => Reply> {
  const py = await loadPyodide(indexURL ? { indexURL } : {});
  await py.loadPackage(['numpy', 'scipy', 'pydantic'], { messageCallback: () => {} });
  for (const [path, text] of Object.entries(SOURCES)) {
    const rel = path.replace(/^(\.\.\/)+/, '');
    py.FS.mkdirTree(rel.slice(0, rel.lastIndexOf('/')));
    py.FS.writeFile(rel, text);
  }
  if (setup) py.runPython(setup);
  const handle = py.pyimport('api.core').handle;
  return (path, body = '') => {
    const out = handle(path, body);
    const [status, json] = out.toJs() as [number, string];
    out.destroy();
    return { status, body: json };
  };
}
