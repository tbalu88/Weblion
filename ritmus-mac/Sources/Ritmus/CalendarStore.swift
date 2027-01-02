import EventKit
import Foundation

/// Wraps EventKit: loads calendars and the events of the selected day.
@MainActor
final class CalendarStore: ObservableObject {
    private let eventStore = EKEventStore()

    @Published var selectedDay: Date = Calendar.current.startOfDay(for: Date())
    @Published var calendars: [EKCalendar] = []
    @Published var hiddenCalendarIDs: Set<String> = []
    @Published var events: [EKEvent] = []
    @Published var authorized = false

    func requestAccess() async {
        do {
            authorized = try await eventStore.requestFullAccessToEvents()
        } catch {
            authorized = false
        }
        guard authorized else { return }
        calendars = eventStore.calendars(for: .event).sorted { $0.title < $1.title }
        reload()
    }

    func goToToday() {
        selectedDay = Calendar.current.startOfDay(for: Date())
        reload()
    }

    func move(byDays days: Int) {
        selectedDay = Calendar.current.date(byAdding: .day, value: days, to: selectedDay) ?? selectedDay
        reload()
    }

    func toggle(_ calendar: EKCalendar) {
        if hiddenCalendarIDs.contains(calendar.calendarIdentifier) {
            hiddenCalendarIDs.remove(calendar.calendarIdentifier)
        } else {
            hiddenCalendarIDs.insert(calendar.calendarIdentifier)
        }
        reload()
    }

    func reload() {
        guard authorized else { return }
        let cal = Calendar.current
        let start = cal.startOfDay(for: selectedDay)
        let end = cal.date(byAdding: .day, value: 1, to: start) ?? start
        let visible = calendars.filter { !hiddenCalendarIDs.contains($0.calendarIdentifier) }
        let predicate = eventStore.predicateForEvents(withStart: start, end: end, calendars: visible)
        events = eventStore.events(matching: predicate).sorted {
            ($0.isAllDay ? 0 : 1, $0.startDate) < ($1.isAllDay ? 0 : 1, $1.startDate)
        }
    }

    func createEvent(title: String, start: Date, minutes: Int, calendar: EKCalendar) throws {
        let event = EKEvent(eventStore: eventStore)
        event.title = title
        event.startDate = start
        event.endDate = start.addingTimeInterval(TimeInterval(minutes * 60))
        event.calendar = calendar
        try eventStore.save(event, span: .thisEvent)
        reload()
    }
}
