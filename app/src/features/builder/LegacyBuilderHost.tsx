/** PLACEHOLDER — the builder agent hosts the legacy builder in an iframe (embed mode). */
export function LegacyBuilderHost({ active }: { active: boolean }) {
  return active ? <section id="buildDirectPane" className="builder-direct-pane" aria-label="개복디 빌더" /> : null
}
