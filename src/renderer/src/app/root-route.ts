import { createRootRoute } from '@tanstack/react-router'
import { AppShell } from './AppShell'

/** Every page's parent, apart from the router so Hoggeymon's own pages (`@game/routes`) can hang from it too. */
export const rootRoute = createRootRoute({ component: AppShell })
