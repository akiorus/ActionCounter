import AppIntents
import SwiftData

// Файл входит в ОБА таргета: приложение и виджет.

/// «+1» по нажатию кнопки в виджете (интерактивный виджет, iOS 17).
struct IncrementActionIntent: AppIntent {
    static let title: LocalizedStringResource = "Отметить действие"

    @Parameter(title: "Действие")
    var actionID: String

    init() {}

    init(actionID: String) {
        self.actionID = actionID
    }

    func perform() async throws -> some IntentResult {
        guard let uuid = UUID(uuidString: actionID) else { return .result() }

        let context = ModelContext(SharedStore.container)
        var descriptor = FetchDescriptor<ActionType>(predicate: #Predicate { $0.uid == uuid })
        descriptor.fetchLimit = 1

        if let action = try context.fetch(descriptor).first {
            let event = ActionEvent(timestamp: .now)
            context.insert(event)
            event.action = action
            try context.save()
        }
        // После выполнения intent система сама перерисует виджет.
        return .result()
    }
}
