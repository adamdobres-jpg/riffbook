import Observation
import StoreKit

/// The subscription. New recordings need it; everything already made stays usable without it.
/// The free week is an introductory offer set up in App Store Connect, so Apple decides who is eligible.
@MainActor @Observable
final class Membership {
    static let shared = Membership()
    static let productIDs = ["io.github.adamdobres-jpg.riffbook.yearly", "io.github.adamdobres-jpg.riffbook.monthly"]

    private(set) var isActive = false
    @ObservationIgnored private var updates: Task<Void, Never>?

    private init() {
        // Renewals, refunds and purchases made on other devices arrive here.
        updates = Task { [weak self] in
            for await update in Transaction.updates {
                if case .verified(let transaction) = update { await transaction.finish() }
                await self?.refresh()
            }
        }
        Task { await refresh() }
    }

    /// Reads what this iPhone already knows, so it works offline.
    func refresh() async {
        #if DEBUG
        if UserDefaults.standard.bool(forKey: "unlocked") {
            isActive = true
            return
        }
        #endif
        var active = false
        for await entitlement in Transaction.currentEntitlements {
            if case .verified(let transaction) = entitlement, Self.productIDs.contains(transaction.productID),
               transaction.revocationDate == nil { active = true }
        }
        isActive = active
    }

    func completed(_ result: Result<Product.PurchaseResult, Error>) async {
        guard case .success(.success(.verified(let transaction))) = result else { return }
        await transaction.finish()
        await refresh()
    }
}
