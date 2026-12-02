import Observation
import SwiftUI

/// Pihenőidő-mérő: a sorozat kipipálásakor indul.
@Observable final class RestTimer {
    var end: Date?
    var length: TimeInterval = 90
    /// Lejárt pihenők száma (a rezgés indítója a szülő nézetben).
    var finished = 0

    func start() { end = .now.addingTimeInterval(length) }
    func add(_ s: TimeInterval) { if let e = end { end = max(.now, e.addingTimeInterval(s)) } }
    func stop() { end = nil }
}

struct RestBar: View {
    @Bindable var timer: RestTimer
    var body: some View {
        if let end = timer.end {
            TimelineView(.periodic(from: .now, by: 0.5)) { ctx in
                let left = max(0, end.timeIntervalSince(ctx.date))
                HStack(spacing: 12) {
                    Button { timer.add(-15) } label: { Text("−15").frame(minWidth: 44, minHeight: 44) }
                    VStack(spacing: 2) {
                        Text("Pihenő").font(.caption).foregroundStyle(.secondary)
                        Text(Fmt.duration(Int(left.rounded(.up)))).font(.title2.weight(.semibold)).monospacedDigit()
                    }
                    .frame(maxWidth: .infinity)
                    Button { timer.add(15) } label: { Text("+15").frame(minWidth: 44, minHeight: 44) }
                    Button("Kihagy") { timer.stop() }.frame(minHeight: 44)
                }
                .padding(.horizontal)
                .padding(.vertical, 6)
                .background(.bar)
                .onChange(of: left == 0) { _, zero in if zero { timer.finished += 1; timer.stop() } }
            }
        }
    }
}
