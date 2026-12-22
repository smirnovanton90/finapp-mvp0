import SwiftUI
import UIKit
import Charts
import PhotosUI
import UniformTypeIdentifiers
import PDFKit
import Speech
import AVFoundation
import Combine

private extension Image {
    init(webIcon name: String) {
        self.init(uiImage: UIImage(named: name + ".png") ?? UIImage())
    }
}

private extension Color {
    init(rgb: Int) {
        self.init(red: Double(rgb >> 16) / 255, green: Double((rgb >> 8) & 255) / 255, blue: Double(rgb & 255) / 255)
    }
    static let accent = Color(rgb: 0x7F5CFF)
    static let muted = Color(rgb: 0xB5AEE6).opacity(0.7)
    static let fill = Color(rgb: 0x5D5FD7)
}

private extension Font {
    static func codec(_ size: CGFloat, _ weight: Font.Weight = .regular) -> Font {
        .custom("CodecProVariable-Regular", fixedSize: size).weight(weight)
    }
}

private struct AuthField: View {
    let title: String
    @Binding var value: String
    var password = false
    var registering = false
    @State private var revealed = false
    @FocusState private var focused: Bool

    var body: some View {
        let prompt = Text(title).foregroundColor(Color(rgb: 0xC5BFF1).opacity(0.6))
        HStack {
            Group {
                if password && !revealed {
                    SecureField(title, text: $value, prompt: prompt)
                } else {
                    TextField(title, text: $value, prompt: prompt)
                }
            }
            .focused($focused)
            .textContentType(password ? (registering ? .newPassword : .password) : .username)
            .textInputAutocapitalization(.never).autocorrectionDisabled()
            .foregroundStyle(.white.opacity(0.85))
            if password {
                Button {
                    revealed.toggle()
                    focused = true
                } label: {
                    Image(systemName: revealed ? "eye.slash" : "eye.fill")
                        .foregroundStyle(Color(rgb: 0x8E81E6).opacity(0.3))
                        .frame(width: 44, height: 44).contentShape(Rectangle())
                }
                .padding(.trailing, -12)
                .accessibilityLabel(revealed ? "Скрыть пароль" : "Показать пароль")
            }
        }
        .font(.codec(16)).padding(.horizontal, 16).frame(height: 50)
        .background(Color.fill.opacity(focused || !value.isEmpty ? 0.4 : 0.22), in: RoundedRectangle(cornerRadius: 9))
    }
}

struct LoginView: View {
    @EnvironmentObject private var session: SessionStore
    @State private var login = ""
    @State private var password = ""
    @State private var repeated = ""
    @State private var registering = false
    @State private var busy = false
    @State private var error: String?
    @State private var server = ""
    @State private var showServer = false

    private var banner: some View {
        VStack(alignment: .leading, spacing: 0) {
            Image(webIcon: "finatik-icon").resizable().scaledToFit().frame(width: 56, height: 56)
                .contextMenu {
                    Button("Настроить сервер") { showServer = true }
                }
            Text("ФИНАТИК").font(.codec(40, .bold)).frame(height: 40).padding(.top, 16)
            Text("Полная картина Ваших финансов").font(.codec(16)).foregroundStyle(Color.muted)
                .frame(minHeight: 22).padding(.top, 12)
        }
        .padding(.horizontal, 24).padding(.bottom, 28)
        .frame(maxWidth: .infinity, minHeight: 280, alignment: .bottomLeading)
        .background(LinearGradient(stops: [
            .init(color: Color(rgb: 0xAB7AFF), location: 0),
            .init(color: Color(rgb: 0x5C29C7), location: 0.32),
            .init(color: Color(rgb: 0x1A0A33), location: 0.68),
            .init(color: Color(rgb: 0x08050D), location: 1)
        ], startPoint: .top, endPoint: .bottom), in: RoundedRectangle(cornerRadius: 28, style: .circular))
    }

    private func gradient(yandex: Bool = false) -> some View {
        GeometryReader { geo in
            let dx = (geo.size.width + geo.size.height) / (4 * max(1, geo.size.width))
            let dy = (geo.size.width + geo.size.height) / (4 * max(1, geo.size.height))
            let mid = Color(rgb: 0x6C5DD7).opacity(yandex ? 0.5 : 1)
            LinearGradient(stops: [
                .init(color: Color(rgb: 0x483BA6).opacity(yandex ? 0.72 : 1), location: 0),
                .init(color: mid, location: 0.57), .init(color: mid, location: 0.79),
                .init(color: Color(rgb: 0x9487F3).opacity(yandex ? 0.62 : 1), location: 1)
            ], startPoint: .init(x: 0.5-dx, y: 0.5-dy), endPoint: .init(x: 0.5+dx, y: 0.5+dy))
        }.clipShape(RoundedRectangle(cornerRadius: 10))
    }

    var body: some View {
        ScrollView {
            VStack(spacing: 18) {
                banner.padding(.bottom, 2)
                Text(registering ? "Регистрация" : "Привет! 👋").font(.codec(24, .semibold)).frame(height: 24)
                if let error {
                    Text(error).font(.codec(14)).multilineTextAlignment(.center)
                        .foregroundStyle(Color(rgb: 0xFB4C4F)).padding(12).frame(maxWidth: .infinity)
                        .background(Color.fill.opacity(0.22), in: RoundedRectangle(cornerRadius: 8))
                }
                AuthField(title: registering ? "Введите желаемый логин" : "Логин", value: $login)
                AuthField(title: registering ? "Введите желаемый пароль" : "Пароль", value: $password, password: true, registering: registering)
                if registering {
                    AuthField(title: "Повторите введенный пароль", value: $repeated, password: true, registering: true)
                } else {
                    Button("Забыли пароль?") { error = "Грустно, конечно, но пока эта кнопка не работает 😉" }
                        .font(.codec(13, .medium)).foregroundStyle(Color.accent)
                        .frame(maxWidth: .infinity, minHeight: 20, alignment: .trailing)
                }
                Button(action: submit) {
                    Text(registering ? (busy ? "Регистрация..." : "Зарегистрироваться") : (busy ? "Вход..." : "Войти"))
                        .font(.codec(16, .medium)).frame(maxWidth: .infinity).frame(height: 50).background(gradient())
                }
                HStack(spacing: 4) {
                    Text(registering ? "Есть аккаунт?" : "Нет аккаунта?").foregroundStyle(Color.muted)
                    Button(registering ? "Войти" : "Зарегистрируйтесь") {
                        registering.toggle()
                        password = ""
                        repeated = ""
                        error = nil
                    }.foregroundStyle(Color.accent).font(.codec(14, .medium))
                }.font(.codec(14)).frame(minHeight: 20)
                if !registering {
                    Button { error = "Вход через Яндекс пока доступен только в веб-версии. Используйте логин и пароль." } label: {
                        HStack(spacing: 10) {
                            Image(webIcon: "counterparty-7736207543").resizable().frame(width: 20, height: 20).clipShape(Circle())
                            Text("Войти через Яндекс").font(.codec(15, .medium))
                        }.frame(maxWidth: .infinity).frame(height: 50).background(gradient(yandex: true))
                    }
                }
            }
            .padding(16).buttonStyle(.plain).foregroundStyle(.white).disabled(busy)
        }
        .scrollDismissesKeyboard(.interactively)
        .background(Color(rgb: 0x040308).ignoresSafeArea())
        .onAppear { server = session.baseURL }
        .alert("Настроить сервер", isPresented: $showServer) {
            TextField("Адрес API", text: $server).keyboardType(.URL).textInputAutocapitalization(.never)
            Button("Отмена", role: .cancel) { server = session.baseURL }
            Button("Готово") { }
        }
    }

    private func submit() {
        guard !busy else { return }
        guard !login.isEmpty, !password.isEmpty else { error = "Введите логин и пароль"; return }
        if registering && password != repeated { error = "Пароли не совпадают"; return }
        if registering && (login.count < 3 || password.count < 8) {
            error = "Логин должен содержать минимум 3 символа, пароль — минимум 8."
            return
        }
        busy = true
        error = nil
        Task {
            defer { busy = false }
            do {
                try await session.signIn(login: login, password: password, baseURL: server.trimmingCharacters(in: .whitespacesAndNewlines), register: registering)
            } catch { self.error = error.localizedDescription }
        }
    }
}


private enum SectionPage: String, Identifiable, CaseIterable {
    case home = "Дэшборд", assets = "Активы", transactions = "Транзакции"
    case plans = "Планы платежей", budgets = "Бюджеты", snapshots = "Срезы планов"
    case categories = "Категории", contacts = "Контрагенты", reports = "Отчеты"
    case assistant = "ИИ", menu = "Меню разделов"
    var id: String { rawValue }
    var icon: String {
        switch self {
        case .home: return "dashboard"
        case .assets: return "assets"
        case .transactions: return "transactions"
        case .plans: return "scheduled"
        case .budgets: return "goals"
        case .snapshots: return "checkpoint"
        case .categories: return "categories"
        case .contacts: return "contacts"
        case .reports: return "monthly-report"
        case .assistant: return "assistant"
        case .menu: return "menu"
        }
    }
}

private struct NavigationIcon: View {
    let page: SectionPage
    let selected: Bool
    var large = false
    var body: some View {
        let size: CGFloat = large ? 56 : page == .menu ? 44 : 32
        ZStack {
            if selected {
                RadialGradient(colors: [Color.accent.opacity(0.55), Color.accent.opacity(0.18), .clear],
                               center: .center, startRadius: 0, endRadius: large ? 36 : 28)
                    .blur(radius: 6)
            }
            Image(webIcon: page.icon).resizable().scaledToFit().frame(width: size, height: size)
        }
        .frame(maxWidth: .infinity).frame(height: large ? 72 : 56)
        .contentShape(Rectangle())
        .accessibilityLabel(page.rawValue)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }
}

private struct FloatingNavigation: View {
    let page: SectionPage
    let select: (SectionPage) -> Void
    private let items: [SectionPage] = [.home, .assets, .menu, .transactions, .assistant]
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @GestureState private var finger: CGFloat?

    @ViewBuilder private var surface: some View {
        if #available(iOS 26.0, *) {
            Capsule().fill(.clear).glassEffect(.regular, in: Capsule())
        } else {
            Capsule().fill(.ultraThinMaterial)
                .overlay(Capsule().strokeBorder(.white.opacity(0.2), lineWidth: 0.8))
        }
    }

    private var lens: some View {
        Capsule()
            .fill(LinearGradient(colors: [.white.opacity(0.2), Color.accent.opacity(0.19)],
                                 startPoint: .top, endPoint: .bottom))
            .overlay(Capsule().strokeBorder(
                LinearGradient(colors: [.white.opacity(0.48), .white.opacity(0.04), .white.opacity(0.23)],
                               startPoint: .topLeading, endPoint: .bottomTrailing), lineWidth: 0.8))
            .shadow(color: .black.opacity(0.22), radius: 4, y: 2)
    }

    var body: some View {
        GeometryReader { proxy in
            let width = max(1, proxy.size.width / CGFloat(items.count))
            let index = items.firstIndex(of: page) ?? 2
            let position = min(4, max(0, finger.map { $0 / width - 0.5 } ?? CGFloat(index)))
            let active = Int(position.rounded())
            let motion: Animation? = reduceMotion ? nil : .spring(duration: 0.42, bounce: 0.24)
            ZStack(alignment: .leading) {
                lens.frame(width: width, height: 54)
                    .scaleEffect(x: finger == nil || reduceMotion ? 1 : 1.09,
                                 y: finger == nil || reduceMotion ? 1 : 1.06)
                    .offset(x: position * width)
                    .animation(finger == nil ? motion : nil, value: position)
                    .animation(motion, value: finger == nil)
                    .allowsHitTesting(false)
                HStack(spacing: 0) {
                    ForEach(items) { item in
                        Button { select(item) } label: {
                            NavigationIcon(page: item, selected: item == items[active])
                                .scaleEffect(item == items[active] && !reduceMotion ? 1.06 : 0.94)
                                .animation(motion, value: active)
                        }
                    }
                }
            }
            .buttonStyle(.plain)
            .contentShape(Rectangle())
            .highPriorityGesture(DragGesture(minimumDistance: 8)
                .updating($finger) { value, state, _ in state = value.location.x }
                .onEnded { value in
                    guard abs(value.translation.width) > abs(value.translation.height),
                          abs(value.location.y - 28) < 70 else { return }
                    select(items[min(4, max(0, Int(value.location.x / width)))])
                })
            .sensoryFeedback(.selection, trigger: active)
        }
        .frame(height: 56).padding(5)
        .background { surface }
        .shadow(color: .black.opacity(0.28), radius: 12, y: 6)
        .frame(maxWidth: 470).padding(.horizontal, 16).padding(.bottom, 4)
    }
}

private struct SectionMenu: View {
    let current: SectionPage
    let select: (SectionPage) -> Void
    @Environment(\.dismiss) private var dismiss
    var body: some View {
        VStack {
            HStack {
                Spacer()
                Button { dismiss() } label: {
                    Image(systemName: "xmark").frame(width: 44, height: 44)
                }.accessibilityLabel("Закрыть")
            }
            ScrollView {
                LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 16), count: 3), spacing: 32) {
                    ForEach(SectionPage.allCases.filter { $0 != .menu && $0 != .assistant }) { item in
                        Button {
                            select(item)
                            dismiss()
                        } label: {
                            VStack(spacing: 10) {
                                NavigationIcon(page: item, selected: current == item, large: true)
                                Text(item.rawValue).font(.codec(15, .medium)).minimumScaleFactor(0.75)
                                    .foregroundStyle(current == item ? Color.accent : Color(rgb: 0xC5BFF1).opacity(0.6))
                            }
                        }.accessibilityElement(children: .ignore).accessibilityLabel(item.rawValue)
                    }
                }.padding(.vertical, 16)
            }.scrollBounceBehavior(.basedOnSize).defaultScrollAnchor(.center)
        }.buttonStyle(.plain).padding(20).background(Color.black.ignoresSafeArea())
    }
}

// The native client deliberately uses the same server as the web app. Never
// merge the legacy simulator-only entries into real balances.
private func money(_ minor: Int, _ currency: String = "RUB") -> String {
    let value = Decimal(minor) / 100
    return value.formatted(.number.locale(Locale(identifier: "ru_RU")).precision(.fractionLength(0...2))) + " " + (currency == "RUB" ? "₽" : currency)
}
private func dateKey(_ date: Date) -> String {
    let formatter = DateFormatter()
    formatter.locale = Locale(identifier: "en_US_POSIX")
    formatter.dateFormat = "yyyy-MM-dd"
    return formatter.string(from: date)
}
private func dayLabel(_ raw: String) -> String {
    let formatter = DateFormatter()
    formatter.locale = Locale(identifier: "en_US_POSIX")
    formatter.dateFormat = "yyyy-MM-dd"
    guard let date = formatter.date(from: String(raw.prefix(10))) else { return raw }
    return date.formatted(.dateTime.day().month(.wide).year().locale(Locale(identifier: "ru_RU")))
}
private func panel<Content: View>(@ViewBuilder _ content: () -> Content) -> some View {
    content().frame(maxWidth: .infinity, alignment: .leading).padding(16)
        .background(Color(rgb: 0x14152F), in: RoundedRectangle(cornerRadius: 12))
}
private let incomeColor = Color(rgb: 0x34D399)
private let expenseColor = Color(rgb: 0xFB4C4F)
private let planColor = Color(rgb: 0xFF8D28)

private func number(_ minor: Int) -> String {
    (Decimal(minor) / 100).formatted(.number.locale(Locale(identifier: "ru_RU")).precision(.fractionLength(0...2)))
}
private enum CurrencyTone { case income, expense, transfer }
private struct NativeCurrencyChip: View {
    let code: String
    var tone: CurrencyTone? = nil
    private var hex: Int {
        switch tone {
        case .income: return 0x34D399
        case .expense: return 0xFB4C4F
        case .transfer: return 0x7F5CFF
        case nil:
            return ["RUB": 0x5544D1, "USD": 0x2E7D32, "EUR": 0x003399, "JPY": 0xBC002D, "CNY": 0xDE2910, "THB": 0x1B8F6A, "KZT": 0x00AFCA, "GBP": 0x9CA3AF, "CHF": 0xE86A62, "AED": 0xD4A017][code.uppercased()] ?? 0x7F5CFF
        }
    }
    private var textColor: Color {
        if let tone { return tone == .transfer ? .white.opacity(0.85) : Color(rgb: 0x191732) }
        func channel(_ v: Int) -> Double { let x = Double(v) / 255; return x <= 0.03928 ? x / 12.92 : pow((x + 0.055) / 1.055, 2.4) }
        let luminance = 0.2126 * channel(hex >> 16) + 0.7152 * channel((hex >> 8) & 255) + 0.0722 * channel(hex & 255)
        return luminance > 0.22 ? Color(rgb: 0x191732) : .white
    }
    var body: some View {
        Text(tone != nil && code.uppercased() == "RUB" ? "RUR" : code.uppercased())
            .font(.codec(12)).foregroundStyle(textColor).padding(.horizontal, 7).frame(height: 24)
            .background(Color(rgb: hex), in: RoundedRectangle(cornerRadius: 4))
            .fixedSize()
    }
}

private struct FilterChip: View {
    let title: String
    var active = false
    var color = Color.accent
    var chevron = false
    var action: () -> Void
    var body: some View {
        Button(action: action) {
            HStack(spacing: 6) {
                Text(title).lineLimit(1)
                if chevron { Image(systemName: "chevron.down").font(.system(size: 11, weight: .medium)).opacity(0.7) }
            }
            .font(.codec(14, .medium)).foregroundStyle(.white.opacity(0.85))
            .padding(.horizontal, 12).frame(height: 36)
            .background(active ? color : Color.fill.opacity(0.22), in: RoundedRectangle(cornerRadius: 9))
            .fixedSize(horizontal: true, vertical: false)
        }.buttonStyle(.plain).accessibilityAddTraits(active ? .isSelected : [])
    }
}

private struct ChipWrap: Layout {
    let spacing: CGFloat = 8
    private func positions(_ width: CGFloat, _ subviews: Subviews) -> ([CGPoint], CGSize) {
        var points: [CGPoint] = []
        var x: CGFloat = 0, y: CGFloat = 0, rowHeight: CGFloat = 0, maxX: CGFloat = 0
        for view in subviews {
            let size = view.sizeThatFits(.unspecified)
            if x > 0 && x + size.width > width { x = 0; y += rowHeight + spacing; rowHeight = 0 }
            points.append(CGPoint(x: x, y: y))
            x += size.width + spacing; rowHeight = max(rowHeight, size.height); maxX = max(maxX, x - spacing)
        }
        return (points, CGSize(width: min(width, maxX), height: y + rowHeight))
    }
    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        positions(proposal.width ?? 10000, subviews).1
    }
    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        let points = positions(bounds.width, subviews).0
        for (i, view) in subviews.enumerated() {
            view.place(at: CGPoint(x: bounds.minX + points[i].x, y: bounds.minY + points[i].y), anchor: .topLeading, proposal: .unspecified)
        }
    }
}
private func toggle<T: Hashable>(_ item: T, in set: inout Set<T>) { if set.contains(item) { set.remove(item) } else { set.insert(item) } }
private let directionChoices = [("INCOME", "Доход", Color(rgb: 0x1B3A32)), ("EXPENSE", "Расход", Color(rgb: 0x3A1F28)), ("TRANSFER", "Перевод", Color.accent)]
private func shortDay(_ key: String) -> String {
    let pieces = key.split(separator: "-")
    return pieces.count == 3 ? "\(pieces[2]).\(pieces[1])" : key
}
private func dateRangeLabel(_ from: String, _ to: String) -> String {
    if from.isEmpty && to.isEmpty { return "Даты" }
    if from.isEmpty { return "до " + shortDay(to) }
    if to.isEmpty { return "с " + shortDay(from) }
    return from == to ? shortDay(from) : shortDay(from) + "–" + shortDay(to)
}
private func parseDay(_ key: String) -> Date? {
    let formatter = DateFormatter(); formatter.locale = Locale(identifier: "en_US_POSIX"); formatter.dateFormat = "yyyy-MM-dd"
    return formatter.date(from: key)
}
private func calendarRange(_ component: Calendar.Component, now: Date = Date()) -> (String, String) {
    var calendar = Calendar.current; calendar.firstWeekday = 2
    let interval = calendar.dateInterval(of: component, for: now)
    let start = interval?.start ?? now
    let end = calendar.date(byAdding: .day, value: -1, to: interval?.end ?? now) ?? now
    return (dateKey(start), dateKey(end))
}

private struct TransactionFilters: Equatable {
    var directions: Set<String> = []
    var types: Set<String> = ["ACTUAL"]
    var confirmed = true, unconfirmed = true
    var active = true, deleted = false
    var dateFrom = "", dateTo = "", minAmount = "", maxAmount = "", comment = ""
    var currencies: Set<String> = []
    var items: Set<Int> = [], related: Set<Int> = [], destinations: Set<Int> = []
    var categories: Set<Int> = [], contacts: Set<Int> = [], plans: Set<Int> = []
    var noContact = false, noPlan = false
    var due: String? = nil, link: String? = nil
    var creators: Set<String> = []
    var checkpoints = false
    var changed: Bool { self != TransactionFilters() }
    var statuses: [String] {
        var result: [String] = []
        if confirmed { result.append("CONFIRMED") }
        if unconfirmed { result.append("UNCONFIRMED") }
        if types.contains("PLANNED") { result += ["REALIZED", "SKIPPED"] }
        return result
    }
    var noResults: Bool { types.isEmpty || (!active && !deleted) || statuses.isEmpty }
    private func amount(_ value: String) -> Int? {
        let cleaned = value.replacingOccurrences(of: ",", with: ".").replacingOccurrences(of: " ", with: "")
        guard let decimal = Decimal(string: cleaned, locale: Locale(identifier: "en_US_POSIX")), decimal >= 0, decimal <= 1000000000000 else { return nil }
        return NSDecimalNumber(decimal: decimal * 100).intValue
    }
    func queryItems(accounts: [Account], search: String) -> [URLQueryItem] {
        var q: [URLQueryItem] = []
        func add(_ key: String, _ value: String) { if !value.isEmpty { q.append(URLQueryItem(name: key, value: value)) } }
        func ids(_ key: String, _ values: Set<Int>) { for value in values.sorted() { add(key, String(value)) } }
        for d in directions.sorted() { add("direction", d) }
        for t in types.sorted() { add("transaction_type", t) }
        for s in statuses { add("status", s) }
        if deleted { add(active ? "include_deleted" : "deleted_only", "true") }
        add("date_from", dateFrom); add("date_to", dateTo)
        add("comment_query", comment); add("search_query", search)
        if let value = amount(minAmount) { add("min_amount", String(value)) }
        if let value = amount(maxAmount) { add("max_amount", String(value)) }
        let linkedCardIDs = Set(accounts.filter { $0.cardAccountID != nil }.map(\.id))
        ids("item_ids", items.subtracting(linkedCardIDs)); ids("card_item_ids", items.intersection(linkedCardIDs))
        ids("related_item_ids", related); ids("transfer_destination_item_ids", destinations)
        ids("category_ids", categories)
        if noContact { add("counterparty_missing", "true") } else { ids("counterparty_ids", contacts) }
        if noPlan { add("plan_missing", "true") } else { ids("plan_ids", plans) }
        if !currencies.isEmpty { ids("currency_item_ids", Set(accounts.filter { currencies.contains($0.currency) }.map(\.id))) }
        if let due { add("due_state", due) }
        if let link { add(link == "missing" ? "realize_link_missing" : "realize_link_present", "true") }
        for creator in creators.sorted() { add("source", creator) }
        return q
    }
}
private enum FilterSheetMode: String, Identifiable {
    case all = "Фильтры", dates = "Период", accounts = "Актив / пассив", categories = "Категории"
    var id: String { rawValue }
}

private struct DateRangeFields: View {
    @Binding var from: String
    @Binding var to: String
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            ChipWrap {
                FilterChip(title: "Неделя", active: from == dateKey(Calendar.current.date(byAdding: .day, value: -6, to: Date()) ?? Date()) && to == dateKey(Date())) {
                    from = dateKey(Calendar.current.date(byAdding: .day, value: -6, to: Date()) ?? Date()); to = dateKey(Date())
                }
                FilterChip(title: "Месяц", active: from == calendarRange(.month).0 && to == calendarRange(.month).1) { (from, to) = calendarRange(.month) }
                FilterChip(title: "Сбросить") { from = ""; to = "" }
            }
            Toggle("С даты", isOn: Binding(get: { !from.isEmpty }, set: { from = $0 ? dateKey(Date()) : "" })).tint(Color.accent)
            if !from.isEmpty { DatePicker("С", selection: Binding(get: { parseDay(from) ?? Date() }, set: { from = dateKey($0) }), displayedComponents: .date) }
            Toggle("По дату", isOn: Binding(get: { !to.isEmpty }, set: { to = $0 ? dateKey(Date()) : "" })).tint(Color.accent)
            if !to.isEmpty { DatePicker("По", selection: Binding(get: { parseDay(to) ?? Date() }, set: { to = dateKey($0) }), displayedComponents: .date) }
        }.environment(\.locale, Locale(identifier: "ru_RU"))
    }
}
private struct FilterSelectionList: View {
    let options: [(Int, String)]
    @Binding var selected: Set<Int>
    @State private var search = ""
    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            TextField("Поиск", text: $search).padding(10).background(Color.fill.opacity(0.22), in: RoundedRectangle(cornerRadius: 9))
            ChipWrap {
                ForEach(options.filter { selected.contains($0.0) } + options.filter { !selected.contains($0.0) && (search.isEmpty || $0.1.localizedCaseInsensitiveContains(search)) }.prefix(search.isEmpty ? 30 : 100), id: \.0) { option in
                    FilterChip(title: option.1, active: selected.contains(option.0)) { toggle(option.0, in: &selected) }
                }
            }
            if search.isEmpty && options.count > 30 { Text("Остальные варианты доступны через поиск").font(.codec(12)).foregroundStyle(Color.muted) }
        }
    }
}
private struct TransactionFilterSheet: View {
    let mode: FilterSheetMode
    let accounts: [Account], categories: [CategoryNode], contacts: [Counterparty], plans: [PaymentPlan]
    @State var filters: TransactionFilters
    let apply: (TransactionFilters) -> Void
    @Environment(\.dismiss) private var dismiss
    private var all: Bool { mode == .all }
    private func section<C: View>(_ title: String, reset: @escaping () -> Void, @ViewBuilder content: () -> C) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack { Text(title).font(.codec(17, .semibold)); Spacer(); Button("Сбросить", action: reset).font(.codec(12)).foregroundStyle(Color.accent) }
            content()
        }
    }
    private var accountOptions: [(Int, String)] { accounts.map { ($0.id, $0.name) } }
    private var categoryOptions: [(Int, String)] { categories.map { ($0.id, $0.name) } }
    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 26) {
                    if all || mode == .dates {
                        section("Период", reset: { filters.dateFrom = ""; filters.dateTo = "" }) { DateRangeFields(from: $filters.dateFrom, to: $filters.dateTo) }
                    }
                    if all {
                        section("Вид транзакции", reset: { filters.directions = [] }) {
                            ChipWrap { ForEach(directionChoices, id: \.0) { d in FilterChip(title: d.1, active: filters.directions.contains(d.0), color: d.2) { toggle(d.0, in: &filters.directions) } } }
                        }
                        section("Сумма", reset: { filters.minAmount = ""; filters.maxAmount = "" }) {
                            HStack {
                                TextField("От", text: $filters.minAmount).keyboardType(.decimalPad).padding(12).background(Color.fill.opacity(0.22), in: RoundedRectangle(cornerRadius: 9))
                                Text("—")
                                TextField("До", text: $filters.maxAmount).keyboardType(.decimalPad).padding(12).background(Color.fill.opacity(0.22), in: RoundedRectangle(cornerRadius: 9))
                            }
                        }
                        section("Валюта", reset: { filters.currencies = [] }) {
                            ChipWrap { ForEach(Array(Set(accounts.map(\.currency))).sorted(), id: \.self) { code in FilterChip(title: code, active: filters.currencies.contains(code)) { toggle(code, in: &filters.currencies) } } }
                        }
                    }
                    if all || mode == .accounts {
                        section("Актив / пассив", reset: { filters.items = [] }) { FilterSelectionList(options: accountOptions, selected: $filters.items) }
                    }
                    if all {
                        section("Связанные активы", reset: { filters.related = [] }) { FilterSelectionList(options: accountOptions, selected: $filters.related) }
                        section("Куда переводится", reset: { filters.destinations = [] }) { FilterSelectionList(options: accountOptions, selected: $filters.destinations) }
                    }
                    if all || mode == .categories {
                        section("Категории", reset: { filters.categories = [] }) { FilterSelectionList(options: categoryOptions, selected: $filters.categories) }
                    }
                    if all {
                        section("Планы платежей", reset: { filters.plans = []; filters.noPlan = false }) {
                            FilterChip(title: "Без плана", active: filters.noPlan) { filters.noPlan.toggle(); if filters.noPlan { filters.plans = [] } }
                            if !filters.noPlan { FilterSelectionList(options: plans.map { ($0.id, $0.name) }, selected: $filters.plans) }
                        }
                        section("Контрагенты", reset: { filters.contacts = []; filters.noContact = false }) {
                            FilterChip(title: "Без контрагента", active: filters.noContact) { filters.noContact.toggle(); if filters.noContact { filters.contacts = [] } }
                            if !filters.noContact { FilterSelectionList(options: contacts.map { ($0.id, $0.displayName) }, selected: $filters.contacts) }
                        }
                        section("Комментарий", reset: { filters.comment = "" }) {
                            TextField("Комментарий", text: $filters.comment).padding(12).background(Color.fill.opacity(0.22), in: RoundedRectangle(cornerRadius: 9))
                        }
                        section("Статус подтверждения", reset: { filters.confirmed = true; filters.unconfirmed = true }) {
                            ChipWrap {
                                FilterChip(title: "Подтверждённые", active: filters.confirmed) { filters.confirmed.toggle() }
                                FilterChip(title: "Неподтверждённые", active: filters.unconfirmed) { filters.unconfirmed.toggle() }
                            }
                        }
                        section("Тип транзакции", reset: { filters.types = ["ACTUAL"] }) {
                            ChipWrap {
                                FilterChip(title: "Фактическая", active: filters.types.contains("ACTUAL")) { toggle("ACTUAL", in: &filters.types) }
                                FilterChip(title: "Плановая", active: filters.types.contains("PLANNED")) { toggle("PLANNED", in: &filters.types) }
                            }
                        }
                        section("Срок платежа", reset: { filters.due = nil }) {
                            ChipWrap {
                                FilterChip(title: "Просрочено", active: filters.due == "overdue") { filters.due = filters.due == "overdue" ? nil : "overdue"; if filters.due != nil { filters.types.insert("PLANNED") } }
                                FilterChip(title: "Не просрочено", active: filters.due == "not_overdue") { filters.due = filters.due == "not_overdue" ? nil : "not_overdue"; if filters.due != nil { filters.types.insert("PLANNED") } }
                            }
                        }
                        section("Связь план и факт", reset: { filters.link = nil }) {
                            ChipWrap {
                                FilterChip(title: "Без связи", active: filters.link == "missing") { filters.link = filters.link == "missing" ? nil : "missing" }
                                FilterChip(title: "Есть связь", active: filters.link == "present") { filters.link = filters.link == "present" ? nil : "present" }
                            }
                        }
                        section("Кто создал", reset: { filters.creators = [] }) {
                            ChipWrap {
                                FilterChip(title: "Мои", active: filters.creators.contains("mine")) { toggle("mine", in: &filters.creators) }
                                FilterChip(title: "Финатик", active: filters.creators.contains("finatik")) { toggle("finatik", in: &filters.creators) }
                            }
                        }
                        section("Статус", reset: { filters.active = true; filters.deleted = false }) {
                            ChipWrap { FilterChip(title: "Активный", active: filters.active) { filters.active.toggle() }; FilterChip(title: "Удалено", active: filters.deleted) { filters.deleted.toggle() } }
                        }
                        Toggle("Контрольные точки", isOn: $filters.checkpoints).tint(Color.accent)
                    }
                }.padding(16)
            }.background(.black)
            .navigationTitle(mode.rawValue).navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Отмена") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) { Button("Применить") { apply(filters); dismiss() }.disabled(!filters.dateFrom.isEmpty && !filters.dateTo.isEmpty && filters.dateFrom > filters.dateTo) }
                if all { ToolbarItem(placement: .bottomBar) { Button("Сбросить фильтры") { filters = TransactionFilters() } } }
            }
        }.tint(Color.accent)
    }
}

private struct NativeTransactionCard: View {
    let item: Transaction
    let accounts: [Account]
    let categories: [CategoryNode]
    let contacts: [Counterparty]
    private var primary: Account? { accounts.first { $0.id == (item.primary_card_item_id ?? item.primary_item_id) } ?? accounts.first { $0.id == item.primary_item_id } }
    private var destination: Account? { accounts.first { $0.id == (item.counterparty_card_item_id ?? item.counterparty_item_id) } ?? accounts.first { $0.id == item.counterparty_item_id } }
    private var planned: Bool { item.transaction_type == "PLANNED" }
    private var transfer: Bool { item.direction == "TRANSFER" }
    private var tint: Color { transfer ? Color.accent : item.direction == "INCOME" ? incomeColor : expenseColor }
    var title: String { transfer ? "Перевод" : categories.first { $0.id == item.category_id }?.name ?? "Без категории" }
    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 8) {
                Image(systemName: transfer ? "arrow.left.arrow.right" : item.direction == "INCOME" ? "arrow.down.left.circle.fill" : "arrow.up.right.circle.fill")
                    .foregroundStyle(tint).font(.system(size: 21))
                Text(title).font(.codec(15, .medium)).lineLimit(2)
                Spacer()
                Text(planned ? "Плановая" : "Фактическая").font(.codec(11)).foregroundStyle(planned ? planColor : Color.muted)
            }
            .padding(12)
            .background(Color(rgb: planned ? 0x3A2714 : transfer ? 0x2A2550 : item.direction == "INCOME" ? 0x1B3A32 : 0x3A1F28))
            VStack(alignment: .leading, spacing: 9) {
                HStack {
                    HStack(spacing: 10) {
                        Text((transfer || item.direction == "EXPENSE" ? "−" : "+") + number(abs(item.minor)))
                            .font(.codec(24, .bold)).foregroundStyle(transfer ? expenseColor : tint).lineLimit(1).minimumScaleFactor(0.65)
                        if let primary { NativeCurrencyChip(code: primary.currency, tone: transfer || item.direction == "EXPENSE" ? .expense : .income) }
                    }
                    Spacer()
                    let status = item.status
                    Label(status == "CONFIRMED" ? "Подтверждена" : status == "REALIZED" ? "Выполнена" : status == "SKIPPED" ? "Пропущена" : "Не подтверждена",
                          systemImage: status == "CONFIRMED" || status == "REALIZED" ? "checkmark.circle.fill" : status == "SKIPPED" ? "minus.circle" : "circle.dashed")
                        .font(.codec(11)).foregroundStyle(status == "CONFIRMED" || status == "REALIZED" ? incomeColor : Color.muted)
                }
                if transfer, let destination {
                    HStack(spacing: 10) {
                        Text("+" + number(abs(item.amount_counterparty ?? item.minor))).font(.codec(24, .bold)).foregroundStyle(incomeColor)
                        NativeCurrencyChip(code: destination.currency, tone: .income)
                    }
                }
                HStack {
                    Label(primary?.name ?? "Счёт №\(item.primary_item_id)", systemImage: "wallet.bifold")
                    if let destination { Image(systemName: "arrow.right"); Text(destination.name) }
                    Spacer()
                    if let name = contacts.first(where: { $0.id == item.counterparty_id })?.displayName { Text(name).lineLimit(1) }
                }.font(.codec(13)).foregroundStyle(Color.muted)
                if let comment = item.comment, !comment.isEmpty { Text(comment).font(.codec(13)).foregroundStyle(.white.opacity(0.7)) }
                if let name = item.plan_name { Label(name, systemImage: "calendar").font(.codec(12)).foregroundStyle(planColor) }
            }.padding(12).background(Color(rgb: 0x14152F))
        }.clipShape(RoundedRectangle(cornerRadius: 10))
    }
}

private struct NativeAssetCard: View {
    let item: Account
    var rate: Double? = nil
    var body: some View {
        panel {
            HStack(spacing: 12) {
                let iconName = item.typeCode == "bank_card" ? (item.cardKind == "CREDIT" ? "bank_card_credit" : "bank_card_debit") : item.typeCode ?? "cash"
                if let icon = UIImage(named: "assets/\(iconName).png") {
                    Image(uiImage: icon).resizable().scaledToFit().frame(width: 48, height: 48)
                } else {
                    Image(systemName: item.liability ? "creditcard.fill" : "wallet.bifold.fill").font(.system(size: 27)).foregroundStyle(Color.accent).frame(width: 48)
                }
                VStack(alignment: .leading, spacing: 5) {
                    Text(item.name).font(.codec(16, .medium)).lineLimit(2)
                    HStack(spacing: 8) {
                        Text(number(item.liability ? -abs(item.primaryMinor) : item.primaryMinor))
                            .font(.codec(21, .semibold)).foregroundStyle(item.liability ? expenseColor : .white).lineLimit(1).minimumScaleFactor(0.65)
                        NativeCurrencyChip(code: item.currency)
                    }
                    if item.currency != "RUB", let rub = item.rubValue(rate: rate) {
                        HStack(spacing: 8) { Text(number(item.liability ? -rub : rub)).font(.codec(12)).foregroundStyle(Color.muted); NativeCurrencyChip(code: "RUB") }
                    }
                }
                Spacer()
                Image(systemName: "chevron.right").font(.system(size: 12)).foregroundStyle(Color.muted)
            }
        }
    }
}

private struct AssetDetails: View {
    let item: Account
    @EnvironmentObject private var session: SessionStore
    @Environment(\.dismiss) private var dismiss
    @State private var history: [CostHistory.Point] = []
    @State private var checkpoints: [Checkpoint] = []
    @State private var loading = true
    @State private var error: String?
    @State private var selectedDate: String?
    private func value(_ point: CostHistory.Point) -> Int {
        switch item.primaryValueKind { case "MARKET": return point.market_rub ?? point.balance_rub
        case "ACQUISITION": return point.acquisition_rub
        case "INVESTED": return point.invested_rub
        default: return point.balance_rub }
    }
    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    NativeAssetCard(item: item)
                    if loading { ProgressView().frame(maxWidth: .infinity) }
                    if let error { Text(error).foregroundStyle(expenseColor) }
                    if !history.isEmpty {
                        panel {
                            VStack(alignment: .leading, spacing: 12) {
                                Text("Динамика стоимости").font(.codec(18, .semibold))
                                if let selectedDate, let p = history.first(where: { $0.date == selectedDate }) {
                                    Text(dayLabel(p.date) + " · " + money(value(p), item.currency)).font(.codec(14)).foregroundStyle(Color.muted)
                                }
                                Chart {
                                    ForEach(history) { point in
                                        LineMark(x: .value("Дата", point.date), y: .value("Стоимость", Double(value(point)) / 100))
                                            .foregroundStyle(Color.accent)
                                    }
                                    ForEach(checkpoints) { checkpoint in
                                        if let point = history.first(where: { $0.date == String(checkpoint.checkpoint_at.prefix(10)) }) {
                                            PointMark(x: .value("Дата", point.date), y: .value("Стоимость", Double(value(point)) / 100))
                                                .foregroundStyle(checkpoint.status == "OK" ? incomeColor : expenseColor)
                                        }
                                    }
                                    if let selectedDate { RuleMark(x: .value("Дата", selectedDate)).foregroundStyle(Color.muted) }
                                }
                                .chartXAxis(.hidden)
                                .chartXSelection(value: $selectedDate)
                                .frame(height: 190)
                            }
                        }
                    }
                    if !checkpoints.isEmpty {
                        Text("Контрольные точки").font(.codec(19, .semibold))
                        ForEach(checkpoints) { point in
                            panel {
                                HStack {
                                    Image(systemName: point.status == "OK" ? "checkmark.circle.fill" : "exclamationmark.circle.fill").foregroundStyle(point.status == "OK" ? incomeColor : expenseColor)
                                    VStack(alignment: .leading) {
                                        Text(dayLabel(point.checkpoint_at))
                                        Text("По учёту: " + money(point.computed_balance_cents, item.currency)).font(.codec(12)).foregroundStyle(Color.muted)
                                    }
                                    Spacer()
                                    Text(money(point.stated_balance_cents, item.currency))
                                }
                            }
                        }
                    }
                    if let open = item.openDate { panel { LabeledContent("Дата открытия", value: dayLabel(open)).font(.codec(14)) } }
                }.padding(16)
            }.background(.black)
            .navigationTitle(item.name).navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Закрыть") { dismiss() } } }
        }.task {
            do {
                async let h: CostHistory = session.get("/items/\(item.id)/cost-history")
                async let c: [Checkpoint] = session.get("/items/\(item.id)/balance-checkpoints")
                history = try await h.points
                checkpoints = try await c
            } catch { self.error = error.localizedDescription }
            loading = false
        }
    }
}

private struct ServerEditor: View {
    let page: SectionPage
    let accounts: [Account]
    let categories: [CategoryNode]
    let contacts: [Counterparty]
    let plans: [PaymentPlan]
    let saved: () async -> Void
    @EnvironmentObject private var session: SessionStore
    @Environment(\.dismiss) private var dismiss
    @State private var name = ""
    @State private var sum = ""
    @State private var comment = ""
    @State private var direction = "EXPENSE"
    @State private var type = "ACTUAL"
    @State private var period = "MONTHLY"
    @State private var scope = "BOTH"
    @State private var kind = "ASSET"
    @State private var assetType = "cash"
    @State private var currency = "RUB"
    @State private var currencies: [Currency] = []
    @State private var account: Int?
    @State private var destination: Int?
    @State private var category: Int?
    @State private var contact: Int?
    @State private var plan: Int?
    @State private var date = Date()
    @State private var busy = false
    @State private var error: String?
    private var transaction: Bool { page == .transactions }
    private var categoriesForDirection: [CategoryNode] {
        categories.filter { $0.enabled != false && (page == .budgets || $0.scope == direction || $0.scope == "BOTH") }
    }
    private var minor: Int? {
        let cleaned = sum.replacingOccurrences(of: ",", with: ".").replacingOccurrences(of: " ", with: "")
        guard cleaned.range(of: #"^[0-9]{1,11}(\.[0-9]{1,2})?$"#, options: .regularExpression) != nil,
              let decimal = Decimal(string: cleaned, locale: Locale(identifier: "en_US_POSIX")) else { return nil }
        return NSDecimalNumber(decimal: decimal * 100).intValue
    }
    private var valid: Bool {
        if transaction { return (minor ?? 0) > 0 && account != nil && (direction == "TRANSFER" ? destination != nil && destination != account : category != nil) }
        if page == .snapshots { return true }
        if name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { return false }
        if page == .assets { return minor != nil && (kind != "LIABILITY" || (minor ?? 0) > 0) }
        if page == .budgets { return category != nil && (minor ?? 0) > 0 }
        return true
    }
    var body: some View {
        NavigationStack {
            Form {
                if transaction {
                    Picker("Тип", selection: $type) { Text("Фактическая").tag("ACTUAL"); Text("Плановая").tag("PLANNED") }.pickerStyle(.segmented)
                    Picker("Операция", selection: $direction) { Text("Расход").tag("EXPENSE"); Text("Доход").tag("INCOME"); Text("Перевод").tag("TRANSFER") }.pickerStyle(.segmented)
                    Picker("Счёт", selection: $account) {
                        Text("Выберите счёт").tag(Int?.none)
                        ForEach(accounts.filter { $0.selectable }) { Text($0.name).tag(Optional($0.id)) }
                    }
                    if direction == "TRANSFER" {
                        Picker("На счёт", selection: $destination) {
                            Text("Выберите счёт").tag(Int?.none)
                            ForEach(accounts.filter { $0.selectable && $0.id != account && $0.currency == accounts.first(where: { $0.id == account })?.currency }) { Text($0.name).tag(Optional($0.id)) }
                        }
                    } else {
                        categoryPicker
                        Picker("Контрагент", selection: $contact) {
                            Text("Не указан").tag(Int?.none)
                            ForEach(contacts) { Text($0.displayName).tag(Optional($0.id)) }
                        }
                    }
                    TextField("Сумма", text: $sum).keyboardType(.decimalPad)
                    DatePicker("Дата и время", selection: $date)
                    if type == "PLANNED" {
                        Picker("План", selection: $plan) {
                            Text("Без плана").tag(Int?.none)
                            ForEach(plans.filter { $0.direction == direction }) { Text($0.name).tag(Optional($0.id)) }
                        }
                    }
                    TextField("Комментарий", text: $comment, axis: .vertical)
                } else {
                    TextField(page == .snapshots ? "Название (необязательно)" : "Название", text: $name)
                    if page == .assets {
                        Picker("Тип", selection: $kind) { Text("Актив").tag("ASSET"); Text("Обязательство").tag("LIABILITY") }.pickerStyle(.segmented)
                        if kind == "ASSET" {
                            Picker("Вид актива", selection: $assetType) { Text("Наличные").tag("cash"); Text("Прочий актив").tag("other_asset") }
                        }
                        Picker("Валюта", selection: $currency) {
                            if currencies.isEmpty { Text("Российский рубль").tag("RUB") }
                            ForEach(currencies) { Text($0.iso_char_code + " · " + $0.name).tag($0.iso_char_code) }
                        }
                        TextField("Начальный остаток", text: $sum).keyboardType(.decimalPad)
                        DatePicker("Дата открытия", selection: $date, in: ...Date(), displayedComponents: .date)
                    } else if page == .budgets {
                        categoryPicker
                        Picker("Период", selection: $period) { Text("Месяц").tag("MONTHLY"); Text("Неделя").tag("WEEKLY"); Text("Год").tag("YEARLY") }
                        TextField("Сумма, ₽", text: $sum).keyboardType(.decimalPad)
                    } else if page == .plans {
                        Picker("Направление", selection: $direction) { Text("Расход").tag("EXPENSE"); Text("Доход").tag("INCOME") }.pickerStyle(.segmented)
                        TextField("Комментарий", text: $comment)
                    } else if page == .categories {
                        Picker("Направление", selection: $scope) { Text("Доходы и расходы").tag("BOTH"); Text("Расходы").tag("EXPENSE"); Text("Доходы").tag("INCOME") }
                    }
                }
                if let error { Text(error).foregroundStyle(expenseColor) }
                if busy { ProgressView() }
            }
            .scrollContentBackground(.hidden).background(.black)
            .navigationTitle(transaction ? "Новая транзакция" : page.rawValue).navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Отмена") { dismiss() }.disabled(busy) }
                ToolbarItem(placement: .confirmationAction) { Button("Сохранить") { Task { await save() } }.disabled(!valid || busy) }
            }
        }.tint(Color.accent)
        .onChange(of: direction) { _, _ in category = nil; plan = nil; destination = nil }
        .onChange(of: account) { _, _ in destination = nil }
        .task {
            if page == .assets { do { currencies = try await session.get("/currencies") } catch { self.error = error.localizedDescription } }
        }
    }
    private var categoryPicker: some View {
        Picker("Категория", selection: $category) {
            Text("Выберите категорию").tag(Int?.none)
            ForEach(categoriesForDirection) { Text($0.name).tag(Optional($0.id)) }
        }
    }
    private func save() async {
        busy = true; error = nil
        defer { busy = false }
        let title = name.trimmingCharacters(in: .whitespacesAndNewlines)
        do {
            switch page {
            case .transactions:
                guard let account, let minor else { return }
                var payload: [String: Any] = ["primary_item_id": account, "amount_rub": minor, "direction": direction,
                    "transaction_type": type, "transaction_date": ISO8601DateFormatter().string(from: date), "timezone": TimeZone.current.identifier,
                    "status": type == "ACTUAL" ? "CONFIRMED" : "UNCONFIRMED"]
                if direction == "TRANSFER" { payload["counterparty_item_id"] = destination; payload["amount_counterparty"] = minor }
                else { payload["category_id"] = category; payload["counterparty_id"] = contact }
                if type == "PLANNED" { payload["plan_id"] = plan }
                if !comment.isEmpty { payload["comment"] = comment }
                let _: Transaction = try await session.mutate("/transactions", body: payload)
            case .assets:
                let _: Account = try await session.mutate("/items", body: ["kind": kind, "type_code": kind == "LIABILITY" ? "other_liability" : assetType,
                    "name": title, "currency_code": currency, "open_date": dateKey(date), "initial_balance_minor": minor ?? 0])
            case .plans:
                let _: PaymentPlan = try await session.mutate("/plans", body: ["name": title, "direction": direction, "comment": comment])
            case .budgets:
                guard let category, let minor else { return }
                let _: Budget = try await session.mutate("/budgets", body: ["name": title, "period": period, "category_id": category, "amount_rub": minor])
            case .categories:
                let _: CategoryNode = try await session.mutate("/categories", body: ["name": title, "scope": scope])
            case .contacts:
                let _: Counterparty = try await session.mutate("/counterparties", body: ["name": title, "entity_type": "LEGAL"])
            case .snapshots:
                let _: Snapshot = try await session.mutate("/plan-snapshots", body: title.isEmpty ? [:] : ["label": title])
            default: return
            }
            await saved()
            dismiss()
        } catch { self.error = error.localizedDescription }
    }
}

private struct CashflowLayerSelection: Equatable {
    var fact = true, planned = false, budgets = false
    mutating func change(_ key: WritableKeyPath<Self, Bool>) {
        self[keyPath: key].toggle()
        if !fact && !planned && !budgets { fact = true }
    }
}
private struct NativeCashflowRow: Identifiable {
    let name: String
    let categoryID: Int?
    var fact: Int = 0, planned: Int = 0, gap: Int = 0
    var id: String { name }
    func amount(_ layers: CashflowLayerSelection) -> Int {
        (layers.fact ? fact : 0) + (layers.planned ? planned : 0) + (layers.budgets ? gap : 0)
    }
}
private struct CashflowPeriodSheet: View {
    @State var from: String
    @State var to: String
    let apply: (String, String) -> Void
    @Environment(\.dismiss) private var dismiss
    var body: some View {
        NavigationStack {
            VStack(alignment: .leading, spacing: 18) {
                ChipWrap {
                    FilterChip(title: "Неделя", active: from == calendarRange(.weekOfYear).0 && to == calendarRange(.weekOfYear).1) { (from, to) = calendarRange(.weekOfYear) }
                    FilterChip(title: "Месяц", active: from == calendarRange(.month).0 && to == calendarRange(.month).1) { (from, to) = calendarRange(.month) }
                    FilterChip(title: "Год", active: from == calendarRange(.year).0 && to == calendarRange(.year).1) { (from, to) = calendarRange(.year) }
                }
                DatePicker("С", selection: Binding(get: { parseDay(from) ?? Date() }, set: { from = dateKey($0) }), displayedComponents: .date)
                DatePicker("По", selection: Binding(get: { parseDay(to) ?? Date() }, set: { to = dateKey($0) }), displayedComponents: .date)
                Spacer()
            }.padding(16).background(.black).environment(\.locale, Locale(identifier: "ru_RU"))
            .navigationTitle("Отчётный период").navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Отмена") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) { Button("Применить") { apply(from, to); dismiss() }.disabled(from.isEmpty || to.isEmpty || from > to) }
            }
        }.tint(Color.accent)
    }
}

private struct ChatFilePayload {
    let filename: String
    let mime: String
    var text = ""
    var image: String? = nil
    var dictionary: [String: Any] {
        var result: [String: Any] = ["filename": String(filename.prefix(260)), "mime": mime, "kind": image == nil ? "text" : "image", "text": text, "char_count": text.unicodeScalars.count]
        if let image { result["data_base64"] = image }
        return result
    }
}
private struct ChatPendingFile: Identifiable {
    let id = UUID()
    let name: String
    let parts: [ChatFilePayload]
    var note: String? = nil
    var thumbnail: UIImage? {
        guard let value = parts.first?.image, let bytes = Data(base64Encoded: value) else { return nil }
        return UIImage(data: bytes)
    }
    static let maxBytes = 8 * 1024 * 1024
    static var supportedTypes: [UTType] {
        [.image, .pdf, .plainText, .commaSeparatedText, .tabSeparatedText, .json] + ["md", "log"].compactMap { UTType(filenameExtension: $0) }
    }
    static func jpeg(_ image: UIImage, filename: String) throws -> ChatFilePayload {
        let longest = max(image.size.width, image.size.height)
        guard longest > 0 else { throw APIError.message("Не удалось прочитать изображение") }
        let scale = min(1, 1600 / longest)
        let size = CGSize(width: max(1, image.size.width * scale), height: max(1, image.size.height * scale))
        let format = UIGraphicsImageRendererFormat(); format.scale = 1; format.opaque = true
        let reduced = UIGraphicsImageRenderer(size: size, format: format).image { context in
            UIColor.white.setFill(); context.fill(CGRect(origin: .zero, size: size))
            image.draw(in: CGRect(origin: .zero, size: size))
        }
        guard let data = reduced.jpegData(compressionQuality: 0.82), data.count <= 6_000_000 else { throw APIError.message("Не удалось подготовить изображение") }
        return ChatFilePayload(filename: filename, mime: "image/jpeg", image: data.base64EncodedString())
    }
    static func prepare(data: Data, name: String, type: UTType?) throws -> ChatPendingFile {
        guard !data.isEmpty, data.count <= maxBytes else { throw APIError.message("«\(name)»: файл пустой или больше 8 МБ") }
        let lowerName = name.lowercased()
        if lowerName.hasSuffix(".xlsx") || type?.identifier == "org.openxmlformats.spreadsheetml.sheet" {
            throw APIError.message("Формат XLSX пока не поддерживается в iOS. Откройте файл в веб-версии или пришлите данные текстом/CSV.")
        }
        if type?.conforms(to: .pdf) == true || lowerName.hasSuffix(".pdf") {
            guard let document = PDFDocument(data: data), !document.isLocked, document.pageCount > 0 else { throw APIError.message("Не удалось открыть PDF «\(name)»") }
            guard document.pageCount <= 8 else {
                throw APIError.message("PDF «\(name)» содержит \(document.pageCount) стр., а можно прикрепить не больше 8. Разбейте документ на части.")
            }
            var parts: [ChatFilePayload] = []
            for index in 0..<document.pageCount {
                guard let page = document.page(at: index) else { throw APIError.message("Не удалось прочитать страницу PDF") }
                let rect = page.bounds(for: .mediaBox)
                guard rect.width > 0, rect.height > 0 else { throw APIError.message("Некорректный размер страницы PDF") }
                let scale = min(2, 1600 / max(rect.width, rect.height))
                let thumbnail = page.thumbnail(of: CGSize(width: rect.width * scale, height: rect.height * scale), for: .mediaBox)
                parts.append(try jpeg(thumbnail, filename: "\(String(name.prefix(220)))#p\(index + 1)"))
            }
            return ChatPendingFile(name: name, parts: parts, note: "\(parts.count) стр.")
        }
        if type?.conforms(to: .image) == true || UIImage(data: data) != nil {
            guard let image = UIImage(data: data) else { throw APIError.message("Не удалось открыть «\(name)»") }
            return ChatPendingFile(name: name, parts: [try jpeg(image, filename: name)])
        }
        let ext = (name as NSString).pathExtension.lowercased()
        guard type?.conforms(to: .text) == true || type?.conforms(to: .json) == true || ["txt","csv","tsv","json","md","log"].contains(ext) else { throw APIError.message("Формат «\(name)» не поддерживается") }
        guard let decoded = String(data: data, encoding: .utf8) ?? String(data: data, encoding: .utf16) ?? String(data: data, encoding: .windowsCP1251) else { throw APIError.message("Не удалось прочитать текст «\(name)»") }
        let clean = decoded.replacingOccurrences(of: "\u{0000}", with: "").trimmingCharacters(in: .whitespacesAndNewlines)
        guard !clean.isEmpty else { throw APIError.message("Файл «\(name)» пустой") }
        guard clean.unicodeScalars.count <= 60_000 else {
            throw APIError.message("«\(name)» содержит \(clean.unicodeScalars.count) символов, а лимит — 60 000. Разделите файл на части и прикрепите их по очереди.")
        }
        return ChatPendingFile(name: name, parts: [ChatFilePayload(filename: name, mime: type?.preferredMIMEType ?? "text/plain", text: clean)])
    }
    static func read(_ url: URL) throws -> ChatPendingFile {
        let granted = url.startAccessingSecurityScopedResource()
        defer { if granted { url.stopAccessingSecurityScopedResource() } }
        let details = try url.resourceValues(forKeys: [.fileSizeKey, .contentTypeKey])
        guard (details.fileSize ?? 0) <= maxBytes else { throw APIError.message("«\(url.lastPathComponent)» больше 8 МБ") }
        return try prepare(data: Data(contentsOf: url), name: url.lastPathComponent, type: details.contentType)
    }
}

@MainActor private final class ChatDictation: ObservableObject {
    @Published private(set) var listening = false
    @Published private(set) var finishing = false
    @Published private(set) var requesting = false
    @Published private(set) var transcript = ""
    @Published private(set) var levels: [CGFloat] = Array(repeating: 0.08, count: 25)
    @Published var error: String?
    private let engine = AVAudioEngine()
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var recognition: SFSpeechRecognitionTask?
    private var recognizer: SFSpeechRecognizer?
    private var hasTap = false
    private var generation = UUID()
    private var completion: ((String) -> Void)?
    private var lastMeter = Date.distantPast
    func start() async {
        guard !listening, !finishing, !requesting else { return }
        let id = UUID(); generation = id
        requesting = true; transcript = ""; error = nil
        defer { if generation == id { requesting = false } }
        let speech = await withCheckedContinuation { continuation in
            SFSpeechRecognizer.requestAuthorization { continuation.resume(returning: $0) }
        }
        guard generation == id else { return }
        guard speech == .authorized else { error = "Разрешите распознавание речи в настройках iOS."; return }
        let microphone = await withCheckedContinuation { continuation in
            AVAudioApplication.requestRecordPermission { continuation.resume(returning: $0) }
        }
        guard generation == id else { return }
        guard microphone else { error = "Разрешите доступ к микрофону в настройках iOS."; return }
        guard let recognizer = SFSpeechRecognizer(locale: Locale(identifier: "ru-RU")), recognizer.isAvailable else { error = "Распознавание речи сейчас недоступно."; return }
        self.recognizer = recognizer
        do {
            try AVAudioSession.sharedInstance().setCategory(.record, mode: .measurement, options: [])
            try AVAudioSession.sharedInstance().setActive(true)
            let request = SFSpeechAudioBufferRecognitionRequest()
            request.shouldReportPartialResults = true
            request.requiresOnDeviceRecognition = recognizer.supportsOnDeviceRecognition
            self.request = request
            let node = engine.inputNode
            let format = node.outputFormat(forBus: 0)
            guard format.sampleRate > 0, format.channelCount > 0 else { throw APIError.message("Микрофон недоступен") }
            node.installTap(onBus: 0, bufferSize: 1024, format: format) { [weak self] buffer, _ in
                request.append(buffer)
                guard let samples = buffer.floatChannelData?[0], buffer.frameLength > 0 else { return }
                let count = Int(buffer.frameLength)
                var power: Float = 0
                for index in 0..<count { power += samples[index] * samples[index] }
                let level = CGFloat(min(1, max(0.08, sqrt(power / Float(count)) * 11)))
                Task { @MainActor [weak self] in
                    guard let self, self.listening, self.generation == id, Date().timeIntervalSince(self.lastMeter) > 0.055 else { return }
                    self.lastMeter = Date()
                    self.levels = Array(self.levels.dropFirst()) + [level]
                }
            }
            hasTap = true
            engine.prepare(); try engine.start()
            listening = true
            recognition = recognizer.recognitionTask(with: request) { [weak self] result, failure in
                let text = result?.bestTranscription.formattedString
                let isFinal = result?.isFinal ?? false
                let failureMessage = failure?.localizedDescription
                Task { @MainActor [weak self] in
                    guard let self, self.generation == id else { return }
                    if let text { self.transcript = text }
                    if isFinal || failureMessage != nil {
                        if self.finishing { self.finishNow() }
                        else if self.listening {
                            self.stopAudio()
                            if self.transcript.isEmpty { self.error = failureMessage ?? "Речь не распознана"; self.cancel() }
                            else { self.listening = false; self.finishing = true; self.finishNow(keepTranscript: true) }
                        }
                    }
                }
            }
        } catch { stopAudio(); cancel(); self.error = error.localizedDescription }
    }
    func finish(_ onText: @escaping (String) -> Void) {
        guard listening || !transcript.isEmpty else { return }
        completion = onText
        if !listening { finishNow(); return }
        finishing = true; listening = false
        stopAudio(); request?.endAudio()
        let id = generation
        Task { @MainActor [weak self] in
            try? await Task.sleep(nanoseconds: 1_500_000_000)
            guard let self, self.generation == id, self.finishing else { return }
            self.finishNow()
        }
    }
    private func finishNow(keepTranscript: Bool = false) {
        let result = transcript
        let callback = completion
        cancel()
        if keepTranscript && callback == nil { transcript = result }
        callback?(result)
    }
    func cancel() {
        generation = UUID()
        stopAudio(); recognition?.cancel(); recognition = nil; request = nil; recognizer = nil
        listening = false; finishing = false; requesting = false; transcript = ""; completion = nil
        levels = Array(repeating: 0.08, count: 25)
    }
    private func stopAudio() {
        if engine.isRunning { engine.stop() }
        if hasTap { engine.inputNode.removeTap(onBus: 0); hasTap = false }
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }
}
private struct ChatPressStyle: ButtonStyle {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    func makeBody(configuration: Configuration) -> some View {
        configuration.label.scaleEffect(configuration.isPressed && !reduceMotion ? 0.91 : 1)
            .opacity(configuration.isPressed ? 0.75 : 1)
            .animation(reduceMotion ? nil : .spring(duration: 0.23, bounce: 0.32), value: configuration.isPressed)
    }
}

private struct ChatComposer: View {
    @Binding var draft: String
    @Binding var files: [ChatPendingFile]
    let sending: Bool
    let send: () -> Void
    @StateObject private var voice = ChatDictation()
    @FocusState private var focused: Bool
    @State private var filePicker = false
    @State private var photoPicker = false
    @State private var photos: [PhotosPickerItem] = []
    @State private var importing = false
    @State private var error: String?
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.scenePhase) private var scenePhase
    private var canSend: Bool { !draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || !files.isEmpty }
    private var dictating: Bool { voice.listening || voice.finishing || voice.requesting || !voice.transcript.isEmpty }
    private var animation: Animation? { reduceMotion ? nil : .spring(duration: 0.36, bounce: 0.22) }
    @ViewBuilder private var surface: some View {
        if #available(iOS 26, *) {
            RoundedRectangle(cornerRadius: 26).fill(.clear).glassEffect(.regular.tint(Color(rgb: 0x29214C).opacity(0.32)), in: RoundedRectangle(cornerRadius: 26))
        } else {
            RoundedRectangle(cornerRadius: 26).fill(.ultraThinMaterial)
                .overlay(RoundedRectangle(cornerRadius: 26).strokeBorder(.white.opacity(0.16), lineWidth: 0.8))
        }
    }
    private func control(_ icon: String, label: String, prominent: Bool = false, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: icon).font(.system(size: 19, weight: .semibold))
                .foregroundStyle(prominent ? .white : Color.accent.opacity(0.95))
                .frame(width: 42, height: 42)
                .background(prominent ? Color.accent : Color.fill.opacity(0.16), in: Circle())
        }.buttonStyle(ChatPressStyle()).accessibilityLabel(label)
    }
    private func append(_ item: ChatPendingFile) throws {
        guard files.count < 5 else { throw APIError.message("Можно прикрепить до 5 файлов.") }
        let all = (files + [item]).flatMap(\.parts)
        guard all.filter({ $0.image != nil }).count <= 12, all.count <= 16 else { throw APIError.message("Можно отправить до 12 изображений или страниц PDF.") }
        guard all.reduce(0, { $0 + $1.text.unicodeScalars.count }) <= 120_000 else { throw APIError.message("Суммарный текст вложений превышает 120 тыс. символов.") }
        guard all.reduce(0, { $0 + ($1.image?.count ?? 0) }) <= 24_000_000 else { throw APIError.message("Суммарный размер изображений слишком большой.") }
        withAnimation(animation) { files.append(item) }
    }
    private func importURLs(_ result: Result<[URL], Error>) {
        do {
            let urls = try result.get()
            guard !urls.isEmpty, !importing else { return }
            importing = true
            Task {
                defer { importing = false }
                for url in urls {
                    do {
                        guard files.count < 5 else { throw APIError.message("Можно прикрепить до 5 файлов.") }
                        let item = try await Task.detached(priority: .userInitiated) { try ChatPendingFile.read(url) }.value
                        try append(item)
                    } catch { self.error = error.localizedDescription; break }
                }
            }
        } catch { self.error = error.localizedDescription }
    }
    private func importPhotos(_ items: [PhotosPickerItem]) async {
        importing = true
        defer { importing = false; photos = [] }
        for item in items {
            do {
                guard let data = try await item.loadTransferable(type: Data.self) else { throw APIError.message("Не удалось загрузить фото") }
                let type = item.supportedContentTypes.first { $0.conforms(to: .image) }
                let name = "Фото-\(files.count + 1)." + (type?.preferredFilenameExtension ?? "jpg")
                let file = try await Task.detached(priority: .userInitiated) { try ChatPendingFile.prepare(data: data, name: name, type: type) }.value
                try append(file)
            } catch { self.error = error.localizedDescription; break }
        }
    }
    private func acceptDictation() {
        voice.finish { text in
            let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
            if !trimmed.isEmpty { draft += (draft.isEmpty || draft.last?.isWhitespace == true ? "" : " ") + trimmed }
            focused = true
        }
    }
    private var attachmentStrip: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach(files) { file in
                    HStack(spacing: 8) {
                        if let image = file.thumbnail { Image(uiImage: image).resizable().scaledToFill().frame(width: 37, height: 37).clipShape(RoundedRectangle(cornerRadius: 8)) }
                        else { Image(systemName: "doc.text.fill").font(.system(size: 22)).foregroundStyle(Color.accent).frame(width: 34) }
                        VStack(alignment: .leading, spacing: 3) {
                            Text(file.name).font(.codec(12, .medium)).lineLimit(1)
                            Text(file.note ?? (file.parts.first?.image == nil ? "Документ" : "Изображение")).font(.codec(10)).foregroundStyle(.white.opacity(0.6)).lineLimit(1)
                        }.frame(maxWidth: 125, alignment: .leading)
                        Button { withAnimation(animation) { files.removeAll { $0.id == file.id } } } label: { Image(systemName: "xmark.circle.fill").font(.system(size: 20)).foregroundStyle(.white.opacity(0.7)).frame(width: 29, height: 36) }
                            .buttonStyle(ChatPressStyle()).accessibilityLabel("Удалить \(file.name)").disabled(sending)
                    }.padding(7).background(Color.fill.opacity(0.19), in: RoundedRectangle(cornerRadius: 13))
                }
            }
        }
    }
    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            if !files.isEmpty { attachmentStrip.transition(.opacity.combined(with: .move(edge: .bottom))) }
            if dictating {
                VStack(alignment: .leading, spacing: 8) {
                    Text(voice.requesting ? "Подключаем микрофон…" : voice.finishing ? "Распознаём речь…" : voice.listening ? "Слушаю…" : "Диктовка готова")
                        .font(.codec(13, .medium)).foregroundStyle(Color.accent)
                    if !voice.transcript.isEmpty { Text(voice.transcript).font(.codec(15)).lineLimit(4).foregroundStyle(.white.opacity(0.9)) }
                    HStack(spacing: 3) {
                        ForEach(voice.levels.indices, id: \.self) { i in Capsule().fill(Color.accent.opacity(0.9)).frame(maxWidth: .infinity).frame(height: 4 + 30 * voice.levels[i]) }
                    }.frame(height: 36).animation(reduceMotion ? nil : .easeOut(duration: 0.1), value: voice.levels)
                        .accessibilityHidden(true)
                }.padding(.horizontal, 7).padding(.top, 6)
                HStack {
                    control("xmark", label: "Отменить диктовку") { voice.cancel() }
                    Spacer()
                    control("checkmark", label: "Добавить распознанный текст", prominent: true) { acceptDictation() }.disabled(voice.requesting || voice.finishing)
                }
            } else {
                TextField("Сообщение Финатику…", text: $draft, axis: .vertical)
                    .font(.codec(16)).lineLimit(1...5).focused($focused)
                    .padding(.horizontal, 8).padding(.vertical, 7)
                    .disabled(sending).accessibilityLabel("Сообщение Финатику")
                HStack(spacing: 10) {
                    Menu {
                        Button { focused = false; filePicker = true } label: { Label("Файлы", systemImage: "folder") }
                        Button { focused = false; photoPicker = true } label: { Label("Фото", systemImage: "photo.on.rectangle") }
                    } label: {
                        Image(systemName: "paperclip").font(.system(size: 19, weight: .semibold))
                            .foregroundStyle(Color.accent).frame(width: 42, height: 42)
                            .background(Color.fill.opacity(0.16), in: Circle())
                    }.accessibilityLabel("Прикрепить файл или фото").disabled(sending || importing || files.count >= 5)
                    if importing { ProgressView().controlSize(.small).accessibilityLabel("Загрузка вложений") }
                    Spacer()
                    if sending {
                        ProgressView().frame(width: 42, height: 42).accessibilityLabel("Отправка сообщения")
                    } else {
                        control("mic.fill", label: "Голосовой ввод") {
                            focused = false
                            Task { await voice.start() }
                        }.disabled(importing)
                        if canSend {
                            control("arrow.up", label: "Отправить", prominent: true) { focused = false; send() }
                                .disabled(importing).transition(.scale(scale: 0.75).combined(with: .opacity))
                        }
                    }
                }
            }
        }.padding(10).background { surface }
            .animation(animation, value: canSend)
            .animation(animation, value: dictating)
            .animation(animation, value: files.count)
            .padding(.horizontal, 12).padding(.vertical, 6)
            .fileImporter(isPresented: $filePicker, allowedContentTypes: ChatPendingFile.supportedTypes, allowsMultipleSelection: true, onCompletion: importURLs)
            .photosPicker(isPresented: $photoPicker, selection: $photos, maxSelectionCount: max(1, 5 - files.count), matching: .images)
            .onChange(of: photos) { _, value in if !value.isEmpty { Task { await importPhotos(value) } } }
            .onChange(of: voice.error) { _, value in if let value { error = value; voice.error = nil } }
            .onChange(of: scenePhase) { _, phase in if phase == .background { voice.cancel() } }
            .onDisappear { voice.cancel() }
            .alert("Финатик", isPresented: Binding(get: { error != nil }, set: { if !$0 { error = nil } })) { Button("OK") { error = nil } } message: { Text(error ?? "") }
    }
}

struct DashboardView: View {
    @EnvironmentObject private var session: SessionStore
    @State private var page: SectionPage = .home
    @State private var tray = false
    @State private var editor: SectionPage?
    @State private var selectedAsset: Account?
    @State private var selectedTransaction: Transaction?
    @State private var query = ""
    @State private var filters = TransactionFilters()
    @State private var filterSheet: FilterSheetMode?
    @State private var listedCheckpoints: [ListedCheckpoint] = []
    @State private var transactionRequest = UUID()
    @State private var transactions: [Transaction] = []
    @State private var planned: [Transaction] = []
    @State private var nextCursor: String?
    @State private var accounts: [Account] = []
    @State private var rates: [String: Double] = [:]
    @State private var categories: [CategoryNode] = []
    @State private var contacts: [Counterparty] = []
    @State private var plans: [PaymentPlan] = []
    @State private var budgets: [Budget] = []
    @State private var progress: [BudgetProgress] = []
    @State private var snapshots: [Snapshot] = []
    @State private var cashflow: Cashflow?
    @State private var flowFrom = calendarRange(.month).0
    @State private var flowTo = calendarRange(.month).1
    @State private var flowPeriodOpen = false
    @State private var flowLayers = CashflowLayerSelection()
    @State private var incomeExpanded = false
    @State private var expenseExpanded = false
    @State private var excludedIncome: Set<String> = []
    @State private var excludedExpense: Set<String> = []
    @State private var flowBudgetReady = false
    @State private var flowLoading = false
    @State private var messages: [AIMessage] = []
    @State private var draft = ""
    @State private var chatFiles: [ChatPendingFile] = []
    @State private var keyboardVisible = false
    @State private var chatError: String?
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var sending = false
    @State private var busy = false
    @State private var error: String?
    @State private var mutationError: String?
    private var activeAccounts: [Account] { accounts.filter(\.active) }
    private var flatCategories: [CategoryNode] { categories.flatMap(\.flattened) }
    private var assets: Int { activeAccounts.filter { !$0.liability }.reduce(0) { $0 + ($1.rubValue(rate: rates[$1.currency]) ?? 0) } }
    private var debts: Int { activeAccounts.filter(\.liability).reduce(0) { $0 + ($1.rubValue(rate: rates[$1.currency]) ?? 0) } }
    private var incompleteCapital: Bool { activeAccounts.contains { $0.rubValue(rate: rates[$0.currency]) == nil } }
    private var title: String { page == .assets ? "Активы и обязательства" : page.rawValue }
    private var canAdd: Bool { [.assets, .transactions, .plans, .budgets, .categories, .contacts, .snapshots].contains(page) }
    private func matches(_ text: String) -> Bool { query.isEmpty || text.localizedCaseInsensitiveContains(query) }
    private func select(_ item: SectionPage) { query = ""; page = item }
    private func heading(_ icon: String, _ title: String, _ subtitle: String = "") -> some View {
        HStack(spacing: 8) {
            Image(webIcon: icon).resizable().scaledToFit().frame(width: 42, height: 42)
            VStack(alignment: .leading, spacing: 3) {
                Text(title).font(.codec(21, .semibold))
                if !subtitle.isEmpty { Text(subtitle).font(.codec(13)).foregroundStyle(Color.muted) }
            }
            Spacer()
        }
    }
    private func empty(_ message: String) -> some View {
        panel { Text(message).font(.codec(15)).foregroundStyle(Color.muted) }
    }
    private func transactionCard(_ item: Transaction) -> some View {
        Button { selectedTransaction = item } label: { NativeTransactionCard(item: item, accounts: accounts, categories: flatCategories, contacts: contacts) }
            .buttonStyle(.plain)
    }
    private var netWorth: some View {
        VStack(spacing: 0) {
            Text(incompleteCapital ? "Нет курса для части активов" : money(assets - debts)).font(.codec(29, .semibold)).lineLimit(1).minimumScaleFactor(0.65)
                .frame(maxWidth: .infinity, alignment: .leading).padding(20).background(Color(rgb: 0x4B4197))
            HStack {
                VStack(alignment: .leading, spacing: 4) { Text("Активы").foregroundStyle(Color.muted); Text(money(assets)).font(.codec(17, .medium)) }
                Spacer()
                VStack(alignment: .leading, spacing: 4) { Text("Обязательства").foregroundStyle(Color.muted); Text(money(-debts)).font(.codec(17, .medium)) }
            }.font(.codec(13)).padding(18).background(Color(rgb: 0x14152F))
        }.clipShape(RoundedRectangle(cornerRadius: 12))
    }
    private var flowPeriodLabel: String {
        if let date = parseDay(flowFrom), calendarRange(.month, now: date).0 == flowFrom && calendarRange(.month, now: date).1 == flowTo {
            return "За " + date.formatted(.dateTime.month(.wide).year().locale(Locale(identifier: "ru_RU")))
        }
        return dateRangeLabel(flowFrom, flowTo)
    }
    private func budgetRange(_ budget: Budget) -> (String, String) {
        switch budget.period {
        case "WEEKLY": return calendarRange(.weekOfYear)
        case "YEARLY": return calendarRange(.year)
        case "CUSTOM": return (budget.custom_start_date ?? "", budget.custom_end_date ?? "")
        default: return calendarRange(.month)
        }
    }
    private func flowRows(income: Bool, side: Cashflow.Side) -> [NativeCashflowRow] {
        var rows: [String: NativeCashflowRow] = [:]
        for category in side.categories {
            rows[category.name] = NativeCashflowRow(name: category.name, categoryID: category.category_id, fact: abs(category.rub_cents), planned: abs(category.planned_rub_cents ?? 0))
        }
        if flowLayers.budgets && flowBudgetReady {
            var budgetSums: [String: (amount: Int, fact: Int)] = [:]
            for budget in budgets {
                let range = budgetRange(budget)
                guard range.0 == flowFrom && range.1 == flowTo,
                      let root = categories.first(where: { $0.flattened.contains { $0.id == budget.category_id } }),
                      let category = root.flattened.first(where: { $0.id == budget.category_id }),
                      (category.scope == "INCOME") == income else { continue }
                if rows[root.name] == nil { rows[root.name] = NativeCashflowRow(name: root.name, categoryID: root.id) }
                let actual = progress.first { $0.goal_id == budget.id }?.rub_cents ?? 0
                let previous = budgetSums[root.name] ?? (0, 0)
                budgetSums[root.name] = (previous.amount + budget.amount_rub, previous.fact + max(actual, 0))
            }
            for (name, budget) in budgetSums {
                if var row = rows[name] {
                    row.gap = max(0, budget.amount - (flowLayers.fact ? budget.fact : 0) - (flowLayers.planned ? row.planned : 0))
                    rows[name] = row
                }
            }
        }
        return rows.values.filter { $0.amount(flowLayers) > 0 }.sorted { $0.amount(flowLayers) > $1.amount(flowLayers) }
    }
    private func flowCategoryIcon(_ row: NativeCashflowRow) -> some View {
        let icon = flatCategories.first { $0.id == row.categoryID }?.icon_name ?? row.name
        let filename = icon.replacingOccurrences(of: "/", with: "／")
        return Group {
            if let uiImage = UIImage(named: "categories/\(filename).png") {
                Image(uiImage: uiImage).resizable().scaledToFit()
            } else { Image(systemName: "square.grid.2x2").resizable().scaledToFit().foregroundStyle(Color.accent).padding(5) }
        }.frame(width: 28, height: 28)
    }
    private func openFlowTransactions(_ income: Bool, row: NativeCashflowRow) {
        guard let categoryID = row.categoryID else { return }
        filters = TransactionFilters()
        filters.directions = [income ? "INCOME" : "EXPENSE"]
        filters.dateFrom = flowFrom; filters.dateTo = flowTo
        filters.categories = [categoryID]
        if flowLayers.planned { filters.types = flowLayers.fact ? ["ACTUAL", "PLANNED"] : ["PLANNED"] }
        select(.transactions)
    }
    private func flowCard(income: Bool, side: Cashflow.Side) -> some View {
        let rows = flowRows(income: income, side: side)
        let expanded = income ? incomeExpanded : expenseExpanded
        let excluded = income ? excludedIncome : excludedExpense
        let amountColor = income ? incomeColor : expenseColor
        let excludedRows = rows.filter { excluded.contains($0.name) }
        let plannedFull = (income ? cashflow?.planned_income_rub_cents : cashflow?.planned_expense_rub_cents) ?? 0
        let factTotal = max(0, side.total_rub_cents - excludedRows.reduce(0) { $0 + $1.fact })
        let planTotal = max(0, plannedFull - excludedRows.reduce(0) { $0 + $1.planned })
        let budgetTotal = rows.filter { !excluded.contains($0.name) }.reduce(0) { $0 + $1.gap }
        let total = (flowLayers.fact ? factTotal : 0) + (flowLayers.planned ? planTotal : 0) + (flowLayers.budgets ? budgetTotal : 0)
        let count = rows.filter { excluded.contains($0.name) }.count
        return VStack(spacing: 0) {
            Button {
                withAnimation(.easeInOut(duration: 0.2)) { if income { incomeExpanded.toggle() } else { expenseExpanded.toggle() } }
            } label: {
                HStack(spacing: 12) {
                    Text(income ? "+" : "−").font(.codec(28, .semibold)).foregroundStyle(amountColor)
                    VStack(alignment: .leading, spacing: 4) {
                        if flowLoading { ProgressView() }
                        else { Text(number(total)).font(.codec(28, .semibold)).foregroundStyle(amountColor).monospacedDigit().lineLimit(1).minimumScaleFactor(0.65) }
                        if count > 0 { Text("Исключено: \(count)").font(.codec(12)).foregroundStyle(.white.opacity(0.7)) }
                    }
                    Spacer()
                    Image(systemName: expanded ? "arrow.up" : "arrow.down").font(.system(size: 20, weight: .medium)).frame(width: 36, height: 36).foregroundStyle(.white.opacity(0.85))
                }
                .padding(.horizontal, 24).padding(.vertical, 18)
                .background(Color(rgb: income ? 0x1B3A32 : 0x3A1F28))
            }.buttonStyle(.plain).accessibilityLabel(income ? "Доходы" : "Расходы")
            if expanded {
                VStack(spacing: 8) {
                    if rows.isEmpty { Text("Нет операций").font(.codec(14)).foregroundStyle(.white.opacity(0.55)).frame(maxWidth: .infinity, alignment: .leading) }
                    ForEach(rows) { row in
                        Button { openFlowTransactions(income, row: row) } label: {
                            HStack(spacing: 8) {
                                flowCategoryIcon(row)
                                Text(row.name).font(.codec(14)).foregroundStyle(.white.opacity(0.55)).strikethrough(excluded.contains(row.name)).lineLimit(1)
                                Spacer()
                                Text((income ? "" : "−") + number(row.amount(flowLayers))).font(.codec(16, .medium)).foregroundStyle(amountColor).monospacedDigit().strikethrough(excluded.contains(row.name))
                            }.opacity(excluded.contains(row.name) ? 0.55 : 1)
                        }.buttonStyle(.plain)
                        .contextMenu {
                            Button(excluded.contains(row.name) ? "Вернуть в сумму" : "Исключить из суммы") {
                                if income { toggle(row.name, in: &excludedIncome) } else { toggle(row.name, in: &excludedExpense) }
                            }
                        }
                    }
                }.padding(.horizontal, 24).padding(.vertical, 18).background(Color(rgb: 0x14152F))
            }
        }.clipShape(RoundedRectangle(cornerRadius: 10))
    }
    private func layerChip(_ title: String, _ label: String, active: Bool, enabled: Bool = true, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(title).font(.codec(14, .medium)).frame(width: 36, height: 36)
                .background(active ? Color.accent : Color.fill.opacity(0.22), in: RoundedRectangle(cornerRadius: 9))
        }.buttonStyle(.plain).disabled(!enabled).opacity(enabled ? 1 : 0.4).accessibilityLabel(label).accessibilityAddTraits(active ? .isSelected : [])
    }
    private var flow: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 8) {
                Image(webIcon: "cashflow").resizable().scaledToFit().frame(width: 44, height: 44)
                VStack(alignment: .leading, spacing: 4) {
                    Text("Доходы и расходы").font(.codec(22, .semibold)).lineLimit(2).minimumScaleFactor(0.8)
                    Button { flowPeriodOpen = true } label: {
                        Text(flowPeriodLabel).font(.codec(13, .semibold)).foregroundStyle(Color.accent).lineLimit(1)
                    }.buttonStyle(.plain)
                }
                Spacer(minLength: 0)
                HStack(spacing: 4) {
                    layerChip("Ф", "Факт", active: flowLayers.fact) { flowLayers.change(\.fact) }
                    layerChip("П", "Плановые платежи", active: flowLayers.planned) { flowLayers.change(\.planned) }
                    layerChip("Б", "Бюджеты", active: flowLayers.budgets, enabled: flowBudgetReady) { flowLayers.change(\.budgets) }
                }
            }
            if let data = cashflow {
                flowCard(income: true, side: data.income)
                flowCard(income: false, side: data.expense)
            } else if flowLoading || busy {
                panel { ProgressView().frame(maxWidth: .infinity) }
            } else { empty("Нет данных за выбранный период") }
        }
    }
    private var dashboard: some View {
        VStack(alignment: .leading, spacing: 14) {
            heading("net-worth", "Чистые активы", "на текущий момент")
            Button { select(.assets) } label: { netWorth }.buttonStyle(.plain)
            heading("scheduled", "Плановые платежи")
            if planned.isEmpty { empty("Нет предстоящих платежей") }
            else { ForEach(planned.prefix(3)) { transactionCard($0) } }
            Button("Все плановые платежи") { filters = TransactionFilters(); filters.types = ["PLANNED"]; select(.transactions) }.foregroundStyle(Color.accent)
            flow
            heading("ai-assistant", "ИИ-помощник")
            Button { select(.assistant) } label: { panel { Label("Обсудить мои финансы", systemImage: "sparkles") } }.buttonStyle(.plain)
        }
    }
    private var assetPage: some View {
        VStack(alignment: .leading, spacing: 12) {
            netWorth
            ForEach([false, true], id: \.self) { liability in
                let rows = activeAccounts.filter { $0.liability == liability && matches($0.name) }
                if !rows.isEmpty {
                    heading("assets", liability ? "Обязательства" : "Активы")
                    ForEach(rows) { item in Button { selectedAsset = item } label: { NativeAssetCard(item: item, rate: rates[item.currency]) }.buttonStyle(.plain) }
                }
            }
            if activeAccounts.filter({ matches($0.name) }).isEmpty && !busy { empty("Активы не найдены") }
        }
    }
    private var transactionsPage: some View {
        VStack(alignment: .leading, spacing: 12) {
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    Button { filterSheet = .all } label: {
                        Image(webIcon: "filter").resizable().scaledToFit().frame(width: 20, height: 20)
                            .frame(width: 36, height: 36).background(filters.changed ? Color.accent : Color.fill.opacity(0.22), in: RoundedRectangle(cornerRadius: 9))
                    }.buttonStyle(.plain).accessibilityLabel("Все фильтры")
                    ForEach(directionChoices, id: \.0) { d in
                        FilterChip(title: d.1, active: filters.directions.contains(d.0), color: d.2) { toggle(d.0, in: &filters.directions) }
                    }
                    FilterChip(title: dateRangeLabel(filters.dateFrom, filters.dateTo), active: !filters.dateFrom.isEmpty || !filters.dateTo.isEmpty, chevron: true) { filterSheet = .dates }
                    FilterChip(title: "Актив / пассив", active: !filters.items.isEmpty, chevron: true) { filterSheet = .accounts }
                    FilterChip(title: "Категория", active: !filters.categories.isEmpty, chevron: true) { filterSheet = .categories }
                    FilterChip(title: "Мои", active: filters.creators.contains("mine")) { toggle("mine", in: &filters.creators) }
                    FilterChip(title: "Финатик", active: filters.creators.contains("finatik")) { toggle("finatik", in: &filters.creators) }
                }
            }
            let rows = transactions
            let days = Array(Set(rows.map { String($0.transaction_date.prefix(10)) } + listedCheckpoints.map { String($0.checkpoint_at.prefix(10)) })).sorted(by: >)
            if rows.isEmpty && listedCheckpoints.isEmpty && !busy { empty("Транзакции не найдены") }
            ForEach(days, id: \.self) { day in
                Text(dayLabel(day)).font(.codec(14, .medium)).foregroundStyle(Color.muted).padding(.top, 8)
                ForEach(rows.filter { $0.transaction_date.hasPrefix(day) }) { transactionCard($0) }
                ForEach(listedCheckpoints.filter { $0.checkpoint_at.hasPrefix(day) }) { point in
                    panel {
                        HStack {
                            Image(systemName: point.status == "OK" ? "checkmark.circle.fill" : "exclamationmark.circle.fill").foregroundStyle(point.status == "OK" ? incomeColor : expenseColor)
                            VStack(alignment: .leading) { Text("Контрольная точка"); Text(point.item_name).font(.codec(12)).foregroundStyle(Color.muted) }
                            Spacer()
                            Text(number(point.stated_balance_cents))
                            NativeCurrencyChip(code: accounts.first { $0.id == point.item_id }?.currency ?? "RUB")
                        }
                    }
                }
            }
            if nextCursor != nil {
                Button("Загрузить ещё") { Task { await loadTransactions(append: true) } }.foregroundStyle(Color.accent).disabled(busy)
            }
        }
    }
    private var plansPage: some View {
        VStack(alignment: .leading, spacing: 12) {
            if plans.isEmpty && !busy { empty("Планов пока нет") }
            ForEach(plans.filter { matches($0.name) }) { plan in
                panel {
                    VStack(alignment: .leading, spacing: 10) {
                        HStack { Text(plan.name).font(.codec(17, .semibold)); Spacer(); Image(systemName: "calendar").foregroundStyle(Color.accent) }
                        if let comment = plan.comment, !comment.isEmpty { Text(comment).font(.codec(13)).foregroundStyle(Color.muted) }
                        ProgressView(value: Double(plan.realized_count), total: Double(max(1, plan.total_count))).tint(incomeColor)
                        HStack { Text("Выполнено \(plan.realized_count)/\(plan.total_count)"); Spacer(); Text("Просрочено \(plan.overdue_count)").foregroundStyle(plan.overdue_count > 0 ? expenseColor : Color.muted) }.font(.codec(13))
                    }
                }
            }
        }
    }
    private var budgetsPage: some View {
        VStack(alignment: .leading, spacing: 12) {
            if budgets.isEmpty && !busy { empty("Бюджетов пока нет") }
            ForEach(budgets.filter { matches($0.name) }) { budget in
                let actual = progress.first { $0.goal_id == budget.id }?.rub_cents
                panel {
                    VStack(alignment: .leading, spacing: 10) {
                        HStack { Text(budget.name).font(.codec(17, .medium)); Spacer(); Text(budget.period == "YEARLY" ? "Год" : budget.period == "WEEKLY" ? "Неделя" : budget.period == "CUSTOM" ? "Период" : "Месяц").font(.codec(12)).foregroundStyle(Color.muted) }
                        if let actual {
                            ProgressView(value: Double(max(0, min(actual, budget.amount_rub))), total: Double(max(1, budget.amount_rub))).tint(actual > budget.amount_rub ? expenseColor : Color.accent)
                            Text(money(actual) + " из " + money(budget.amount_rub)).font(.codec(14))
                        } else { Text("План: " + money(budget.amount_rub)).font(.codec(14)) }
                    }
                }
            }
        }
    }
    private func categoryRow(_ category: CategoryNode, depth: Int = 0) -> AnyView {
        AnyView(VStack(alignment: .leading, spacing: 8) {
            if let children = category.children, !children.isEmpty {
                DisclosureGroup {
                    ForEach(children) { child in categoryRow(child, depth: depth + 1).padding(.leading, 8) }
                } label: { Text(category.name).font(.codec(15, .medium)) }
            } else { HStack { Text(category.name); Spacer(); if category.enabled == false { Text("Скрыта").font(.codec(12)).foregroundStyle(Color.muted) } } }
        }.padding(12).background(Color(rgb: 0x14152F), in: RoundedRectangle(cornerRadius: 9)))
    }
    private var categoriesPage: some View {
        VStack(alignment: .leading, spacing: 8) {
            ForEach(query.isEmpty ? categories : flatCategories.filter { matches($0.name) }) { categoryRow($0) }
        }
    }
    private var reportPage: some View { flow }
    private func chatBubble(_ message: AIMessage) -> some View {
        let user = message.role == "user"
        return HStack {
            if user { Spacer(minLength: 30) }
            VStack(alignment: .leading, spacing: 8) {
                ForEach(Array((message.attachments ?? []).enumerated()), id: \.offset) { _, attachment in
                    HStack(spacing: 8) {
                        if let value = attachment.data_base64, let data = Data(base64Encoded: value), let image = UIImage(data: data) {
                            Image(uiImage: image).resizable().scaledToFill().frame(width: 46, height: 46).clipShape(RoundedRectangle(cornerRadius: 8))
                        } else { Image(systemName: "doc.text.fill").foregroundStyle(Color.accent).frame(width: 30) }
                        Text(attachment.filename).font(.codec(13, .medium)).lineLimit(2)
                    }.padding(7).background(.white.opacity(0.06), in: RoundedRectangle(cornerRadius: 10))
                }
                if let content = message.content, !content.isEmpty { Text(content).font(.codec(15)).textSelection(.enabled) }
            }.padding(14).background(Color(rgb: user ? 0x302762 : 0x14152F), in: RoundedRectangle(cornerRadius: 14))
            if !user { Spacer(minLength: 18) }
        }
    }
    private var chatPage: some View {
        VStack(alignment: .leading, spacing: 12) {
            if messages.isEmpty && !sending {
                Image(webIcon: "ai-assistant").resizable().scaledToFit().frame(width: 84).frame(maxWidth: .infinity)
                Text("Привет! 👋").font(.codec(24, .semibold)).frame(maxWidth: .infinity)
                Text("Что хотите обсудить?").foregroundStyle(Color.muted).frame(maxWidth: .infinity)
            }
            ForEach(messages.filter { ($0.role == "user" || $0.role == "assistant") && (!($0.content ?? "").isEmpty || !($0.attachments ?? []).isEmpty) }) { message in
                chatBubble(message)
            }
            if sending {
                HStack { Spacer(); VStack(alignment: .leading, spacing: 6) {
                    ForEach(chatFiles) { file in Label(file.name, systemImage: "paperclip").font(.codec(12)).lineLimit(1) }
                    if !draft.isEmpty { Text(draft).font(.codec(15)) }
                }.padding(14).background(Color(rgb: 0x302762), in: RoundedRectangle(cornerRadius: 14)) }
                ProgressView("Финатик думает…").frame(maxWidth: .infinity)
            }
            if let chatError {
                panel { Text(chatError).font(.codec(13)).foregroundStyle(expenseColor) }
            }
        }.padding(.top, 12)
    }
    private var chatHistory: some View {
        ScrollViewReader { proxy in
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 12) {
                    if busy { ProgressView().frame(maxWidth: .infinity) }
                    if let error { panel { Text(error).foregroundStyle(expenseColor) } }
                    chatPage
                    Color.clear.frame(height: 1).id("chat-bottom")
                }.padding(.horizontal, 16).padding(.top, 8).padding(.bottom, 8)
            }.defaultScrollAnchor(.bottom).scrollDismissesKeyboard(.interactively)
                .refreshable { if !sending { await load() } }
                .onChange(of: messages.last?.id) { _, _ in withAnimation(reduceMotion ? nil : .easeOut(duration: 0.22)) { proxy.scrollTo("chat-bottom", anchor: .bottom) } }
                .onChange(of: chatError) { _, value in if value != nil { withAnimation(reduceMotion ? nil : .easeOut(duration: 0.22)) { proxy.scrollTo("chat-bottom", anchor: .bottom) } } }
                .onChange(of: sending) { _, _ in withAnimation(reduceMotion ? nil : .easeOut(duration: 0.22)) { proxy.scrollTo("chat-bottom", anchor: .bottom) } }
                .onChange(of: keyboardVisible) { _, visible in if visible { withAnimation(reduceMotion ? nil : .easeOut(duration: 0.25)) { proxy.scrollTo("chat-bottom", anchor: .bottom) } } }
        }
    }
    @ViewBuilder private var content: some View {
        switch page {
        case .home: dashboard
        case .assets: assetPage
        case .transactions: transactionsPage
        case .plans: plansPage
        case .budgets: budgetsPage
        case .categories: categoriesPage
        case .contacts:
            ForEach(contacts.filter { matches($0.displayName) }) { contact in panel { Label(contact.displayName, systemImage: contact.entity_type == "PERSON" ? "person.crop.circle" : "building.2") } }
            if contacts.isEmpty && !busy { empty("Нет контрагентов") }
        case .snapshots:
            ForEach(snapshots) { snapshot in
                panel {
                    VStack(alignment: .leading, spacing: 8) {
                        Text(snapshot.label ?? snapshot.period_key ?? "Срез плана").font(.codec(17, .medium))
                        Text(dayLabel(snapshot.as_of)).foregroundStyle(Color.muted).font(.codec(13))
                        Text("Планы: \(snapshot.summary.plans_count) · Транзакции: \(snapshot.summary.planned_count) · Бюджеты: \(snapshot.summary.budgets_count)").font(.codec(13))
                    }
                }
            }
            if snapshots.isEmpty && !busy { empty("Срезов пока нет") }
        case .reports: reportPage
        case .assistant: chatPage
        case .menu: EmptyView()
        }
    }

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 12) {
                Menu {
                    Button("Выйти", role: .destructive) { session.signOut() }
                } label: {
                    Text(session.userName.isEmpty ? "П" : session.userName.prefix(1).uppercased())
                        .font(.codec(16, .semibold)).frame(width: 44, height: 44)
                        .background(Color.fill.opacity(0.22), in: Circle())
                }.accessibilityLabel("Профиль")
                Text(page == .home ? (session.userName.isEmpty ? "Финатик" : session.userName) : title).font(.codec(22, .semibold)).lineLimit(2)
                Spacer()
                if canAdd {
                    Button { editor = page } label: { Image(webIcon: "add").resizable().frame(width: 24, height: 24).frame(width: 42, height: 42) }.accessibilityLabel("Добавить")
                }
            }.padding(.horizontal, 16).padding(.vertical, 8)
            if page == .assistant {
                chatHistory
                ChatComposer(draft: $draft, files: $chatFiles, sending: sending) { Task { await send() } }
            } else {
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 12) {
                    if [.assets, .transactions, .contacts, .categories, .plans, .budgets].contains(page) {
                        HStack { Image(systemName: "magnifyingglass").foregroundStyle(Color.muted); TextField("Поиск", text: $query) }
                            .padding(12).background(Color(rgb: 0x14152F), in: RoundedRectangle(cornerRadius: 10))
                    }
                    if busy { ProgressView().frame(maxWidth: .infinity) }
                    if let error { panel { VStack(alignment: .leading, spacing: 8) { Text(error).foregroundStyle(expenseColor); Button("Повторить") { Task { await load() } }.foregroundStyle(Color.accent) } } }
                    content
                }.padding(.horizontal, 16).padding(.top, 8).padding(.bottom, 20)
            }.id(page).scrollDismissesKeyboard(.interactively).refreshable { await load() }
            }
            if page != .assistant || !keyboardVisible {
                FloatingNavigation(page: tray ? .menu : page) { item in if item == .menu { tray = true } else { select(item) } }
                    .transition(.move(edge: .bottom).combined(with: .opacity))
            }
        }
        .animation(reduceMotion ? nil : .easeInOut(duration: 0.22), value: page == .assistant && keyboardVisible)
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillShowNotification)) { _ in keyboardVisible = true }
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillHideNotification)) { _ in keyboardVisible = false }
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardDidShowNotification)) { _ in keyboardVisible = true }
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardDidHideNotification)) { _ in keyboardVisible = false }
        .font(.codec(15)).foregroundStyle(.white.opacity(0.95)).background(Color.black.ignoresSafeArea())
        .task(id: page) { await load() }
        .onChange(of: filters) { _, _ in if page == .transactions { Task { await loadTransactions() } } }
        .onChange(of: query) { _, current in
            if page == .transactions { Task {
                try? await Task.sleep(nanoseconds: 300_000_000)
                if query == current && page == .transactions { await loadTransactions() }
            } }
        }
        .sheet(isPresented: $flowPeriodOpen) {
            CashflowPeriodSheet(from: flowFrom, to: flowTo) { from, to in
                flowFrom = from; flowTo = to
                Task { do { try await fetchFlow() } catch { self.error = error.localizedDescription } }
            }
        }
        .sheet(item: $filterSheet) { mode in
            TransactionFilterSheet(mode: mode, accounts: accounts, categories: flatCategories, contacts: contacts, plans: plans, filters: filters) { filters = $0 }
        }
        .fullScreenCover(isPresented: $tray) { SectionMenu(current: page, select: select) }
        .sheet(item: $editor) { target in ServerEditor(page: target, accounts: accounts, categories: flatCategories, contacts: contacts, plans: plans, saved: { await load() }) }
        .sheet(item: $selectedAsset) { AssetDetails(item: $0) }
        .sheet(item: $selectedTransaction) { item in transactionDetail(item) }
        .alert("Не удалось выполнить действие", isPresented: Binding(get: { mutationError != nil }, set: { if !$0 { mutationError = nil } })) { Button("OK") { mutationError = nil } } message: { Text(mutationError ?? "") }
    }
    private func transactionDetail(_ item: Transaction) -> some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 14) {
                    NativeTransactionCard(item: item, accounts: accounts, categories: flatCategories, contacts: contacts)
                    panel { LabeledContent("Дата", value: dayLabel(item.transaction_date)) }
                    if item.deleted_at == nil && item.transaction_type == "ACTUAL" && item.status == "UNCONFIRMED" {
                        Button("Подтвердить") { Task { await mutateTransaction(item, action: "status", method: "PATCH", body: ["status": "CONFIRMED"]) } }.buttonStyle(.borderedProminent)
                    }
                    if item.deleted_at == nil && item.transaction_type == "PLANNED" && !["REALIZED", "SKIPPED"].contains(item.status) {
                        Button("Провести фактическую") { Task { await mutateTransaction(item, action: "realize") } }.buttonStyle(.borderedProminent)
                        Button("Закрыть без фактической") { Task { await mutateTransaction(item, action: "skip") } }.buttonStyle(.bordered)
                    }
                }.padding(16)
            }.background(.black)
            .navigationTitle("Транзакция").navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Закрыть") { selectedTransaction = nil } } }
        }
    }
    private func mutateTransaction(_ item: Transaction, action: String, method: String = "POST", body: [String: Any]? = nil) async {
        guard !busy else { return }
        busy = true
        do {
            let _: EmptyResponse = try await session.mutate("/transactions/\(item.id)/\(action)", method: method, body: body)
            selectedTransaction = nil
            busy = false
            await load()
        } catch { busy = false; selectedTransaction = nil; mutationError = error.localizedDescription }
    }
    private func fetchReference() async throws {
        async let a: [Account] = session.get("/items?include_closed=true&include_archived=true")
        async let c: [CategoryNode] = session.get("/categories")
        async let p: [Counterparty] = session.get("/counterparties")
        (accounts, categories, contacts) = try await (a, c, p)
        await fetchRatesIfNeeded()
    }
    private func fetchRatesIfNeeded() async {
        guard accounts.contains(where: { $0.currency != "RUB" }) else { return }
        if let result: [ExchangeRate] = try? await session.get("/fx-rates") {
            rates = Dictionary(result.map { ($0.char_code, $0.rate) }, uniquingKeysWith: { _, latest in latest })
        }
    }
    private func fetchFlow() async throws {
        flowLoading = true
        defer { flowLoading = false }
        let start = flowFrom, end = flowTo
        let result: Cashflow = try await session.get("/dashboard/cashflow?date_from=\(start)&date_to=\(end)")
        guard start == flowFrom, end == flowTo else { return }
        cashflow = result
        // Budget gaps use the same current-period progress and exact range matching as the web widget.
        do {
            async let b: [Budget] = session.get("/budgets")
            async let p: [BudgetProgress] = session.get("/budgets/progress")
            if categories.isEmpty { categories = try await session.get("/categories") }
            (budgets, progress) = try await (b, p)
            flowBudgetReady = true
        } catch {
            flowBudgetReady = false
            if flowLayers.budgets { flowLayers.change(\.budgets) }
        }
    }
    private func load() async {
        let current = page
        busy = true; error = nil
        defer { busy = false }
        do {
            switch current {
            case .home:
                try await fetchReference()
                let result: TransactionPage = try await session.get("/transactions/page?transaction_type=PLANNED&status=UNCONFIRMED&limit=100")
                planned = result.items.sorted { $0.transaction_date < $1.transaction_date }
                try await fetchFlow()
            case .assets: accounts = try await session.get("/items"); await fetchRatesIfNeeded()
            case .transactions:
                try await fetchReference()
                plans = try await session.get("/plans")
                await loadTransactions()
            case .plans: plans = try await session.get("/plans")
            case .budgets:
                categories = try await session.get("/categories")
                budgets = try await session.get("/budgets")
                progress = try await session.get("/budgets/progress")
            case .categories: categories = try await session.get("/categories")
            case .contacts: contacts = try await session.get("/counterparties")
            case .reports: try await fetchFlow()
            case .snapshots: snapshots = try await session.get("/plan-snapshots")
            case .assistant:
                let result: AIPage = try await session.get("/users/me/ai/conversation/messages?limit=50")
                let newIDs = Set(result.items.map(\.id))
                messages = (messages.filter { !newIDs.contains($0.id) } + result.items).sorted { $0.id < $1.id }
            case .menu: break
            }
        } catch is CancellationError {} catch { if !Task.isCancelled { self.error = error.localizedDescription } }
    }
    private func loadTransactions(append: Bool = false) async {
        let requested = filters, search = query, requestID = UUID()
        transactionRequest = requestID
        if !append { transactions = []; listedCheckpoints = []; nextCursor = nil }
        busy = true
        defer { if transactionRequest == requestID { busy = false } }
        guard !requested.noResults else { return }
        do {
            var url = URLComponents()
            url.path = "/transactions/page"
            url.queryItems = [URLQueryItem(name: "limit", value: "100")] + requested.queryItems(accounts: accounts, search: search)
            if append, let cursor = nextCursor { url.queryItems?.append(URLQueryItem(name: "cursor", value: cursor)) }
            let result: TransactionPage = try await session.get(url.string ?? "/transactions/page?limit=100")
            guard transactionRequest == requestID, requested == filters, search == query, page == .transactions, !Task.isCancelled else { return }
            if append { let ids = Set(transactions.map(\.id)); transactions += result.items.filter { !ids.contains($0.id) } }
            else { transactions = result.items }
            nextCursor = result.has_more ? result.next_cursor : nil
            if requested.checkpoints && !append {
                var checkpointURL = URLComponents(); checkpointURL.path = "/balance-checkpoints"
                var items: [URLQueryItem] = []
                if !requested.dateFrom.isEmpty { items.append(.init(name: "date_from", value: requested.dateFrom)) }
                if !requested.dateTo.isEmpty { items.append(.init(name: "date_to", value: requested.dateTo)) }
                let allowed = accounts.filter { (requested.items.isEmpty || requested.items.contains($0.id)) && (requested.currencies.isEmpty || requested.currencies.contains($0.currency)) }.map(\.id)
                if !requested.items.isEmpty || !requested.currencies.isEmpty {
                    if allowed.isEmpty { return }
                    items.append(.init(name: "item_ids", value: allowed.map(String.init).joined(separator: ",")))
                }
                checkpointURL.queryItems = items
                let checkpoints: [ListedCheckpoint] = try await session.get(checkpointURL.string ?? "/balance-checkpoints")
                if transactionRequest == requestID { listedCheckpoints = checkpoints.filter { search.isEmpty || $0.item_name.localizedCaseInsensitiveContains(search) } }
            }
        } catch { if transactionRequest == requestID && !Task.isCancelled { self.error = error.localizedDescription } }
    }
    private func send() async {
        let content = draft.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !sending, !content.isEmpty || !chatFiles.isEmpty else { return }
        guard content.unicodeScalars.count <= 32_000 else { chatError = "Сообщение превышает 32 тыс. символов."; return }
        let attachments = chatFiles.flatMap(\.parts).map(\.dictionary)
        sending = true; chatError = nil
        defer { sending = false }
        do {
            let response: AISend = try await session.mutate("/users/me/ai/conversation/messages", body: ["content": content, "attachments": attachments])
            let incoming = [response.user_message, response.assistant_message]
            messages.removeAll { message in incoming.contains { $0.id == message.id } }
            messages += incoming
            messages.sort { $0.id < $1.id }
            draft = ""; chatFiles = []
        } catch { chatError = error.localizedDescription }
    }
}
