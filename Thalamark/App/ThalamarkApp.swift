import SwiftUI
import UIKit

@main
struct ThalamarkApp: App {
    private static let structure = UIColor(red: 57.0 / 255, green: 47.0 / 255, blue: 90.0 / 255, alpha: 1)
    private static let paper = UIColor(red: 1, green: 248.0 / 255, blue: 240.0 / 255, alpha: 1)

    init() {
        let appearance = UINavigationBarAppearance()
        appearance.configureWithOpaqueBackground()
        appearance.backgroundColor = Self.paper
        appearance.titleTextAttributes = [.foregroundColor: Self.structure]
        appearance.largeTitleTextAttributes = [.foregroundColor: Self.structure]
        let bar = UINavigationBar.appearance()
        bar.standardAppearance = appearance
        bar.scrollEdgeAppearance = appearance
        bar.compactAppearance = appearance
    }

    var body: some Scene {
        WindowGroup {
            NavigationStack {
                List {
                    Section {
                        Text("In Settings → Apps → Safari → Extensions, enable Thalamark.")
                        Text("Open a webpage in Safari. In the page menu, choose Thalamark and allow access on sites you want to annotate.")
                        Text("Choose Thalamark from the page menu to show the floating launcher. Tap the launcher to open the annotation tools.")
                    } header: {
                        Text("Set up Safari").foregroundStyle(Color(uiColor: Self.structure))
                    }
                    .listRowBackground(Color(uiColor: Self.paper))

                    Section {
                        Text("Thalamark adds highlights, underlines, and notes to webpages.")
                        Text("The name combines thalamos, Greek for inner chamber, with mark, an annotation or inscription.")
                    } header: {
                        Text("About").foregroundStyle(Color(uiColor: Self.structure))
                    }
                    .listRowBackground(Color(uiColor: Self.paper))
                }
                .scrollContentBackground(.hidden)
                .background(Color(uiColor: Self.paper).ignoresSafeArea())
                .foregroundStyle(Color(uiColor: Self.structure))
                .tint(Color(uiColor: Self.structure))
                .navigationTitle("Thalamark")
            }
            .preferredColorScheme(.light)
        }
    }
}
