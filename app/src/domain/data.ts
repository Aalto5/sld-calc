/**
 * The catalog built from the live legacy data files (nexus/data.js through the
 * virtual:nexus-legacy/data module). Import `catalog` from here in app code; domain
 * functions take the catalog as a parameter so tests can build their own.
 */
import { NEXUS_USER_CONFIG, UNIT_DATABASE } from 'virtual:nexus-legacy/data'
import { CatalogError, createCatalog, type Catalog } from './catalog'

let built: Catalog | null = null
let failure: CatalogError | Error | null = null

try {
  built = createCatalog(UNIT_DATABASE, NEXUS_USER_CONFIG)
} catch (error) {
  failure = error instanceof Error ? error : new Error(String(error))
}

/** Error raised while building the catalog (shown on the boot screen as E1003/E1005). */
export const catalogError = failure

/** The unit catalog. Throws the build error when the data could not be loaded. */
export function getCatalog(): Catalog {
  if (!built) throw failure ?? new CatalogError('E1003', 'UNIT_DATABASE load failed')
  return built
}
