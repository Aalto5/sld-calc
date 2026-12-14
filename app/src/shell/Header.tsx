import type { MainView } from '~/state/ui'

/** PLACEHOLDER — the shell agent ports header#globalHeader (index.html §10). */
export function Header({ view }: { view: MainView }) {
  return <header id="globalHeader" className="global-header" data-view={view} />
}
