import Foundation
import SwiftData
import WidgetKit

// Файл входит в ОБА таргета: приложение и виджет.

/// Общее хранилище приложения и виджета (через App Group).
enum SharedStore {
    /// Должен совпадать с App Group в Signing & Capabilities обоих таргетов (и в project.yml).
    static let appGroup = "group.com.timofeev.actioncounter"

    static let container: ModelContainer = {
        let schema = Schema([ActionType.self, ActionEvent.self])
        // Если App Group не настроен (например, бесплатный Apple ID) — работаем
        // с локальным хранилищем приложения. Тогда виджет данных не увидит.
        let hasGroup = FileManager.default
            .containerURL(forSecurityApplicationGroupIdentifier: appGroup) != nil
        let configuration = ModelConfiguration(
            schema: schema,
            groupContainer: hasGroup ? .identifier(appGroup) : .none
        )
        do {
            return try ModelContainer(for: schema, configurations: [configuration])
        } catch {
            fatalError("Не удалось открыть хранилище: \(error)")
        }
    }()

    /// Сохранить изменения и обновить виджет.
    static func saveAndRefresh(_ context: ModelContext) {
        try? context.save()
        WidgetCenter.shared.reloadAllTimelines()
    }
}
