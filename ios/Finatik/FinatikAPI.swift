import Foundation
import Combine

struct AuthResponse: Decodable {
    let accessToken: String
    struct User: Decodable { let name: String? }
    let user: User?
    enum CodingKeys: String, CodingKey { case accessToken = "access_token", user }
}

struct Account: Decodable, Identifiable {
    let id: Int
    let kind: String
    let name: String
    let typeCode, cardKind, closedAt, archivedAt: String?
    let cardAccountID, balance: Int?
    let currentValueRub: Int
    let currencyCode, openDate, primaryValueKind: String?
    let balanceRub, marketRub, marketCurrency, acquisitionMinor, investedMinor: Int?
    var currency: String { currencyCode ?? "RUB" }
    var primaryMinor: Int {
        switch primaryValueKind {
        case "MARKET": return marketCurrency ?? (currency == "RUB" ? marketRub : nil) ?? balance ?? currentValueRub
        case "ACQUISITION": return acquisitionMinor ?? balance ?? currentValueRub
        case "INVESTED": return investedMinor ?? balance ?? currentValueRub
        default: return balance ?? currentValueRub
        }
    }
    func rubValue(rate: Double?) -> Int? {
        if currency == "RUB" { return abs(primaryMinor) }
        if primaryValueKind == "MARKET", let marketRub { return abs(marketRub) }
        if let rate, rate.isFinite && rate > 0 { return Int((Double(abs(primaryMinor)) * rate).rounded()) }
        if primaryValueKind == "ACQUISITION" || primaryValueKind == "INVESTED" { return nil }
        return balanceRub.map(abs)
    }
    var selectable: Bool { archivedAt == nil && closedAt == nil }

    var active: Bool {
        archivedAt == nil && closedAt == nil && !(typeCode == "bank_card" && cardAccountID != nil)
    }

    var liability: Bool {
        if typeCode == "bank_card" && cardKind != "CREDIT" { return false }
        if typeCode == "bank_card" || typeCode == "counterparty_settlements" {
            return (balance ?? currentValueRub) < 0
        }
        return kind == "LIABILITY"
    }

    enum CodingKeys: String, CodingKey {
        case id, kind, name
        case typeCode = "type_code", cardKind = "card_kind", cardAccountID = "card_account_id"
        case archivedAt = "archived_at", closedAt = "closed_at", balance = "balance_currency_cents"
        case currentValueRub = "current_value_rub"
        case currencyCode = "currency_code", openDate = "open_date", primaryValueKind = "primary_value_kind"
        case balanceRub = "balance_rub_cents", marketRub = "latest_market_value_rub", marketCurrency = "latest_market_value_currency_cents"
        case acquisitionMinor = "acquisition_rub", investedMinor = "invested_rub"
    }
}

@MainActor
final class SessionStore: ObservableObject {
    static let shared = SessionStore()

    @Published var token: String? = UserDefaults.standard.string(forKey: "finatik.accessToken")
    @Published var userName = UserDefaults.standard.string(forKey: "finatik.userName") ?? ""
    @Published var baseURL = UserDefaults.standard.string(forKey: "finatik.baseURL") ?? "http://localhost:8000"

    func signIn(login: String, password: String, baseURL: String, register: Bool = false) async throws {
        self.baseURL = baseURL
        UserDefaults.standard.set(baseURL, forKey: "finatik.baseURL")
        let response: AuthResponse = try await request(
            path: register ? "/auth/register" : "/auth/login", baseURL: baseURL, token: nil,
            method: "POST", body: ["login": login, "password": password]
        )
        token = response.accessToken
        userName = response.user?.name ?? login
        UserDefaults.standard.set(userName, forKey: "finatik.userName")
        UserDefaults.standard.set(response.accessToken, forKey: "finatik.accessToken")
    }

    func signOut() {
        token = nil
        userName = ""
        UserDefaults.standard.removeObject(forKey: "finatik.userName")
        UserDefaults.standard.removeObject(forKey: "finatik.accessToken")
    }

    func accounts(baseURL: String) async throws -> [Account] {
        try await request(path: "/items", baseURL: baseURL, token: token)
    }

    func get<T: Decodable>(_ path: String) async throws -> T {
        try await request(path: path, baseURL: baseURL, token: token)
    }

    func mutate<T: Decodable>(_ path: String, method: String = "POST", body: [String: Any]? = nil) async throws -> T {
        try await request(path: path, baseURL: baseURL, token: token, method: method, body: body)
    }

    private func request<T: Decodable>(path: String, baseURL: String, token: String?, method: String = "GET", body: [String: Any]? = nil) async throws -> T {
        guard let root = URL(string: baseURL), let url = URL(string: path, relativeTo: root) else {
            throw APIError.message("Проверьте адрес сервера")
        }
        var request = URLRequest(url: url)
        request.httpMethod = method
        if method == "POST", path == "/users/me/ai/conversation/messages" { request.timeoutInterval = 180 }
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        if let token { request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
        if let body { request.httpBody = try JSONSerialization.data(withJSONObject: body) }
        let (data, response) = try await URLSession.shared.data(for: request)
        guard let http = response as? HTTPURLResponse else { throw APIError.message("Нет ответа от сервера") }
        guard (200..<300).contains(http.statusCode) else {
            let raw = (try? JSONSerialization.jsonObject(with: data) as? [String: Any])?["detail"]
            let detail = raw as? String ?? (raw as? [[String: Any]])?.compactMap { $0["msg"] as? String }.joined(separator: "\n")
            throw APIError.message(detail ?? (http.statusCode == 401 ? "Неверный логин или пароль" : "Ошибка сервера (\(http.statusCode))"))
        }
        if T.self == EmptyResponse.self { return EmptyResponse() as! T }
        do { return try JSONDecoder().decode(T.self, from: data) }
        catch { throw APIError.message("Сервер вернул данные в неожиданном формате") }
    }
}

enum APIError: LocalizedError {
    case message(String)
    var errorDescription: String? { if case let .message(value) = self { return value }; return nil }
}

struct EmptyResponse: Decodable {}
struct CategoryNode: Decodable, Identifiable {
    let id: Int
    let name, scope: String
    let enabled: Bool?
    let icon_name: String?
    let children: [CategoryNode]?
    var flattened: [CategoryNode] { [self] + (children ?? []).flatMap(\.flattened) }
}
struct Counterparty: Decodable, Identifiable {
    let id: Int
    let name, first_name, last_name, entity_type: String?
    var displayName: String {
        if entity_type == "PERSON" {
            let full = [first_name, last_name].compactMap { $0 }.joined(separator: " ")
            if !full.isEmpty { return full }
        }
        return name ?? "Контрагент №\(id)"
    }
}
struct ExchangeRate: Decodable { let char_code: String; let rate: Double }
struct Transaction: Decodable, Identifiable {
    let id, primary_item_id: Int
    let counterparty_item_id, counterparty_id, category_id, plan_id, parent_transaction_id: Int?
    let primary_card_item_id, counterparty_card_item_id: Int?
    let transaction_date, direction, transaction_type, status: String
    let comment, plan_name, deleted_at: String?
    let amount_rub, amount: Int?
    let amount_counterparty: Int?
    var minor: Int { amount_rub ?? amount ?? 0 }
}
struct TransactionPage: Decodable { let items: [Transaction]; let next_cursor: String?; let has_more: Bool }
struct PaymentPlan: Decodable, Identifiable {
    let id: Int
    let name, direction: String
    let comment: String?
    let total_count, realized_count, overdue_count, upcoming_count: Int
}
struct Budget: Decodable, Identifiable {
    let id, category_id, amount_rub: Int
    let name, period: String
    let custom_start_date, custom_end_date: String?
}
struct BudgetProgress: Decodable { let goal_id, rub_cents: Int }
struct Cashflow: Decodable {
    struct Side: Decodable {
        struct Category: Decodable, Identifiable {
            let category_id: Int?
            let name: String
            let rub_cents: Int
            let planned_rub_cents: Int?
            var id: String { "\(category_id ?? -1)-\(name)" }
        }
        let total_rub_cents: Int
        let categories: [Category]
    }
    let income, expense: Side
    let planned_income_rub_cents, planned_expense_rub_cents: Int?
}
struct Snapshot: Decodable, Identifiable {
    struct Summary: Decodable { let plans_count, planned_count, budgets_count, budgets_target_rub: Int }
    let id: Int
    let label, period_key: String?
    let as_of, reason: String
    let summary: Summary
}
struct AIChatAttachment: Decodable {
    let filename: String
    let mime: String?
    let kind: String
    let char_count: Int?
    let data_base64: String?
}
struct AIMessage: Decodable, Identifiable {
    let id: Int
    let role: String
    let content: String?
    let attachments: [AIChatAttachment]?
}
struct AIPage: Decodable { let items: [AIMessage] }
struct AISend: Decodable { let user_message, assistant_message: AIMessage }
struct Currency: Decodable, Identifiable {
    let iso_char_code, name: String
    var id: String { iso_char_code }
}
struct CostHistory: Decodable {
    struct Point: Decodable, Identifiable {
        let date: String
        let balance_rub, acquisition_rub, invested_rub: Int
        let market_rub: Int?
        var id: String { date }
    }
    let points: [Point]
}
struct Checkpoint: Decodable, Identifiable {
    let id, stated_balance_cents, computed_balance_cents: Int
    let checkpoint_at, status: String
}

struct ListedCheckpoint: Decodable, Identifiable {
    let id, item_id, stated_balance_cents, computed_balance_cents: Int
    let item_name, checkpoint_at, status: String
}
