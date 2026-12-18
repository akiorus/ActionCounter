import SwiftUI
import SwiftData

@main
struct ActionCounterApp: App {
    var body: some Scene {
        WindowGroup {
            RootView()
        }
        .modelContainer(SharedStore.container)
    }
}

struct RootView: View {
    @Environment(\.scenePhase) private var scenePhase
    @State private var tab = 0
    @State private var refreshToken = UUID()
    @State private var wasInBackground = false

    var body: some View {
        TabView(selection: $tab) {
            TodayView()
                .tabItem { Label("Сегодня", systemImage: "hand.tap") }
                .tag(0)
            StatsView()
                .tabItem { Label("Статистика", systemImage: "chart.bar") }
                .tag(1)
            HistoryView()
                .tabItem { Label("История", systemImage: "calendar") }
                .tag(2)
        }
        // При возврате из фона пересоздаём экраны: запросы перечитают хранилище —
        // так подтянутся отметки, сделанные из виджета, и сменится «сегодня».
        .id(refreshToken)
        .onChange(of: scenePhase) { _, phase in
            switch phase {
            case .background:
                wasInBackground = true
            case .active where wasInBackground:
                wasInBackground = false
                refreshToken = UUID()
            default:
                break
            }
        }
    }
}
