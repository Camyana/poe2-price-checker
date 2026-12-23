/** Small helpers for building the simulator's page. */
export type Child = Node | string | null | undefined | false;

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', ...children: Child[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  for (const child of children) if (child) node.append(child);
  return node;
}

export function button(cls: string, onClick: () => void, ...children: Child[]): HTMLButtonElement {
  const b = el('button', cls, ...children);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}

export const pressed = (b: HTMLButtonElement, on: boolean) => {
  b.setAttribute('aria-pressed', String(on));
  return b;
};
