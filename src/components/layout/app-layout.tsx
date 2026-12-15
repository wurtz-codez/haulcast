import { Header } from '@/components/layout/header'
import { MapContainer } from '@/components/layout/map-container'
import { MobileBottomSheet } from '@/components/layout/mobile-bottom-sheet'
import { Sidebar } from '@/components/layout/sidebar'

export function AppLayout() {
  return (
    <div className="bg-background text-foreground flex h-svh min-h-[480px] flex-col overflow-hidden">
      <Header />
      <main id="main" className="relative flex min-h-0 flex-1">
        <aside
          className="border-border bg-background hidden w-[380px] shrink-0 flex-col overflow-y-auto border-r p-5 md:flex"
          aria-label="Trip planning"
        >
          <Sidebar idPrefix="desktop" />
        </aside>
        <MapContainer />
        <MobileBottomSheet>
          <Sidebar idPrefix="mobile" />
        </MobileBottomSheet>
      </main>
    </div>
  )
}
