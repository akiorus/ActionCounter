import Foundation
import SwiftData
import SwiftUI

// Файл входит в ОБА таргета: приложение и виджет.

/// Вид действия, которое считаем (например, «Стакан воды»).
@Model
final class ActionType {
    /// Стабильный идентификатор — по нему виджет и напоминания находят действие.
    var uid: UUID = UUID()
    var name: String = ""
    var emoji: String = "✅"
    var colorIndex: Int = 0
    var sortOrder: Int = 0
    var createdAt: Date = Date.now

    /// Цель на день; 0 — цели нет.
    var dailyGoal: Int = 0

    /// Ежедневное напоминание.
    var reminderEnabled: Bool = false
    /// Время напоминания в минутах от полуночи (по умолчанию 20:00).
    var reminderMinutes: Int = 1200

    /// Все отметки по этому действию. При удалении действия удаляются и они.
    @Relationship(deleteRule: .cascade, inverse: \ActionEvent.action)
    var events: [ActionEvent] = []

    init(name: String, emoji: String, colorIndex: Int, sortOrder: Int) {
        self.uid = UUID()
        self.name = name
        self.emoji = emoji
        self.colorIndex = colorIndex
        self.sortOrder = sortOrder
        self.createdAt = .now
    }
}

/// Одна отметка «сделал» с точным временем.
@Model
final class ActionEvent {
    var timestamp: Date = Date.now
    var action: ActionType?

    init(timestamp: Date = .now) {
        self.timestamp = timestamp
    }
}

extension ActionType {
    static let palette: [Color] = [.blue, .green, .orange, .pink, .purple, .red, .teal, .indigo, .mint, .brown]

    static func color(at index: Int) -> Color {
        palette[abs(index) % palette.count]
    }

    var color: Color { Self.color(at: colorIndex) }

    var title: String { "\(emoji) \(name)" }
}
