import StoreKit
import SwiftUI

enum Links {
    static let privacy = URL(string: "https://adamdobres-jpg.github.io/riffbook/privacy.html")!
    static let support = URL(string: "https://adamdobres-jpg.github.io/riffbook/support.html")!
    static let terms = URL(string: "https://www.apple.com/legal/internet-services/itunes/dev/stdeula/")!
}

/// Apple's own subscription controls, which always show the right price, trial and renewal terms.
struct PaywallView: View {
    @Environment(Membership.self) private var membership
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        SubscriptionStoreView(productIDs: Membership.productIDs) {
            VStack(spacing: 14) {
                Image(systemName: "waveform.badge.mic").font(.system(size: 44)).foregroundStyle(Color.record)
                Text("Catch every idea").font(.system(.largeTitle, design: .serif).weight(.semibold))
                VStack(alignment: .leading, spacing: 10) {
                    Label("Unlimited recordings", systemImage: "infinity")
                    Label("Harmonies and layers over any take", systemImage: "square.stack.3d.up")
                    Label("Key and tempo worked out for you", systemImage: "music.quarternote.3")
                }
                Text("Whatever you record stays yours to play, edit and share, even if you stop subscribing.")
                    .font(.subheadline).foregroundStyle(.secondary)
            }
            .multilineTextAlignment(.center)
            .padding()
        }
        .subscriptionStoreButtonLabel(.multiline)
        .storeButton(.visible, for: .restorePurchases)
        .subscriptionStorePolicyDestination(url: Links.privacy, for: .privacyPolicy)
        .subscriptionStorePolicyDestination(url: Links.terms, for: .termsOfService)
        .onInAppPurchaseCompletion { _, result in await membership.completed(result) }
        .onChange(of: membership.isActive) { _, active in if active { dismiss() } }
    }
}
