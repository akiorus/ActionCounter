import Foundation
import UserNotifications

/// Ежедневные локальные напоминания (без сервера).
enum ReminderScheduler {
    private static func identifier(_ actionID: UUID) -> String {
        "reminder-\(actionID.uuidString)"
    }

    /// Запросить разрешение на уведомления (система спросит один раз).
    static func requestAuthorization() async -> Bool {
        (try? await UNUserNotificationCenter.current()
            .requestAuthorization(options: [.alert, .sound, .badge])) ?? false
    }

    /// Пересоздать напоминание для действия (или убрать, если выключено).
    static func update(actionID: UUID, enabled: Bool, title: String, goal: Int, minutes: Int) {
        let center = UNUserNotificationCenter.current()
        let id = identifier(actionID)
        center.removePendingNotificationRequests(withIdentifiers: [id])
        guard enabled else { return }

        let content = UNMutableNotificationContent()
        content.title = title
        content.body = goal > 0
            ? "Цель на сегодня — \(goal). Не забудьте отметить!"
            : "Не забудьте отметить в счётчике."
        content.sound = .default

        var components = DateComponents()
        components.hour = minutes / 60
        components.minute = minutes % 60
        let trigger = UNCalendarNotificationTrigger(dateMatching: components, repeats: true)

        center.add(UNNotificationRequest(identifier: id, content: content, trigger: trigger))
    }

    static func remove(actionID: UUID) {
        UNUserNotificationCenter.current()
            .removePendingNotificationRequests(withIdentifiers: [identifier(actionID)])
    }
}
