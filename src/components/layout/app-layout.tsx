import { Header } from '@/components/layout/header'
import { MapContainer } from '@/components/layout/map-container'
import { MobileBottomSheet } from '@/components/layout/mobile-bottom-sheet'
import { Sidebar } from '@/components/layout/sidebar'

export function AppLayout() {
  return (
    <div className="bg-background text-foreground flex h-dvh flex-col overflow-hidden">
      <Header />
      <main id="main" className="relative flex min-h-0 flex-1">
        <MobileBottomSheet>
          <Sidebar />
        </MobileBottomSheet>
        <MapContainer />
      </main>
    </div>
  )
}
