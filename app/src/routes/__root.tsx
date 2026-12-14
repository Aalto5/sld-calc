import type { QueryClient } from '@tanstack/react-query'
import { ClientOnly, createRootRouteWithContext, HeadContent, Outlet, Scripts } from '@tanstack/react-router'
import nexusCss from '@legacy/nexus/style.css?url'
import feedbackCss from '@legacy/common/feedback.css?url'
import checklistCss from '@legacy/nexus/checklist.css?url'
import appCss from '~/styles/app.css?url'
import { APP_VERSION, appUrl, BUILD_ID } from '~/config'
import { AppRoot } from '~/shell/AppRoot'
import { BootScreen } from '~/shell/BootScreen'
import { IconSprite } from '~/ui/icons'

export interface RouterContext {
  queryClient: QueryClient
}

const TITLE = '개복디 넥서스 by VAERON'
const DESCRIPTION = '개복디의 히든조합법, 조합 추적, 체크리스트, 유저 스펙 계산, 빌더, 더제로 승단점수 및 혜택 정보 종합 HUB'
const SITE_URL = 'https://nxsweb.github.io/site/'
const OG_IMAGE = `${SITE_URL}asset/brand/og-image-1200x630.png`

export const Route = createRootRouteWithContext<RouterContext>()({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover' },
      { title: TITLE },
      { name: 'description', content: DESCRIPTION },
      { name: 'theme-color', content: '#090c12' },
      // Installed from the home screen it opens as a standalone NEXUS window (asset/brand/site.webmanifest).
      { name: 'mobile-web-app-capable', content: 'yes' },
      { name: 'apple-mobile-web-app-capable', content: 'yes' },
      { name: 'apple-mobile-web-app-title', content: 'NEXUS' },
      { property: 'og:type', content: 'website' },
      { property: 'og:url', content: SITE_URL },
      { property: 'og:title', content: TITLE },
      { property: 'og:description', content: DESCRIPTION },
      { property: 'og:image', content: OG_IMAGE },
      { property: 'og:image:type', content: 'image/png' },
      { property: 'og:image:width', content: '1200' },
      { property: 'og:image:height', content: '630' },
      { property: 'og:image:alt', content: TITLE },
      { name: 'twitter:card', content: 'summary_large_image' },
      { name: 'twitter:title', content: TITLE },
      { name: 'twitter:description', content: DESCRIPTION },
      { name: 'twitter:image', content: OG_IMAGE },
      { name: 'twitter:image:alt', content: TITLE },
    ],
    links: [
      { rel: 'canonical', href: SITE_URL },
      { rel: 'icon', type: 'image/x-icon', href: appUrl('asset/brand/favicon.ico') },
      { rel: 'icon', type: 'image/png', sizes: '96x96', href: appUrl('asset/brand/favicon-96.png') },
      { rel: 'icon', type: 'image/png', sizes: '48x48', href: appUrl('asset/brand/favicon-48.png') },
      { rel: 'icon', type: 'image/png', sizes: '32x32', href: appUrl('asset/brand/favicon-32.png') },
      { rel: 'apple-touch-icon', sizes: '180x180', href: appUrl('asset/brand/apple-touch-icon.png') },
      // Its start_url, scope and shortcuts (?view=) are relative to it, so they resolve to the app base.
      { rel: 'manifest', href: appUrl('asset/brand/site.webmanifest') },
      // Legacy stylesheets, in the legacy order; app.css holds the new app's own rules.
      { rel: 'stylesheet', href: nexusCss },
      { rel: 'stylesheet', href: feedbackCss },
      { rel: 'stylesheet', href: checklistCss },
      { rel: 'stylesheet', href: appCss },
    ],
    // Tabs still running the legacy site poll the page and reload (or offer to) when these
    // literals change (index.html nexusCheckIndexUpdate needs both), so they must stay in
    // exactly this form.
    scripts: [{ children: `window.APP_VERSION = "${APP_VERSION}"; window.APP_BUILD = "${BUILD_ID}";` }],
  }),
  component: RootDocument,
})

function RootDocument() {
  return (
    // Attributes on <html> are set after hydration by the shell (language, view, font scale,
    // boot state); keep this element static so the prerendered shell and the client agree.
    // nexus-booting is legacy's first-paint class: the boot controller removes it.
    <html lang="ko" className="nexus-booting">
      <head>
        <HeadContent />
      </head>
      <body>
        {/* Legacy body order: the shared SVG symbols, the boot screen, then the app. */}
        <IconSprite />
        <BootScreen />
        <ClientOnly>
          <AppRoot>
            <Outlet />
          </AppRoot>
        </ClientOnly>
        <Scripts />
      </body>
    </html>
  )
}
