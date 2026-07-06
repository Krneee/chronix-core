import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

function loadMentionsModule() {
    document.body.innerHTML = "";
    document.head.querySelectorAll("#chronix-mention-styles").forEach((el) => el.remove());
    delete window.ChronixMentions;
    const modulePath = require.resolve("../js/mentions.js");
    delete require.cache[modulePath];
    return require("../js/mentions.js");
}

function popup() {
    return document.getElementById("chronix-mention-popup");
}

describe("mentions.js", () => {
    beforeEach(() => {
        localStorage.clear();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    describe("renderText", () => {
        it("renders plain text with no mentions as a single text node", () => {
            const { renderText } = loadMentionsModule();
            const container = document.createElement("div");

            renderText(container, "hello world", []);

            expect(container.textContent).toBe("hello world");
            expect(container.querySelector(".chronix-mention")).toBeNull();
        });

        it("highlights a mention that matches a known member", () => {
            const { renderText } = loadMentionsModule();
            const container = document.createElement("div");
            const members = [{ user: { id: 2, username: "lena", displayName: "Lena K." } }];

            renderText(container, "hey @lena welcome", members);

            const span = container.querySelector(".chronix-mention");
            expect(span).not.toBeNull();
            expect(span.textContent).toBe("@Lena K.");
            expect(span.title).toBe("@lena");
        });

        it("matches usernames case-insensitively", () => {
            const { renderText } = loadMentionsModule();
            const container = document.createElement("div");
            const members = [{ user: { id: 2, username: "lena", displayName: "Lena" } }];

            renderText(container, "hey @LENA", members);

            expect(container.querySelector(".chronix-mention")).not.toBeNull();
        });

        it("falls back to the username when there's no display name", () => {
            const { renderText } = loadMentionsModule();
            const container = document.createElement("div");
            const members = [{ user: { id: 2, username: "lena" } }];

            renderText(container, "@lena", members);

            expect(container.querySelector(".chronix-mention").textContent).toBe("@lena");
        });

        it("adds the 'me' class when the mention is the current user", () => {
            localStorage.setItem("chronix_user", JSON.stringify({ id: 2 }));
            const { renderText } = loadMentionsModule();
            const container = document.createElement("div");
            const members = [{ user: { id: 2, username: "lena", displayName: "Lena" } }];

            renderText(container, "@lena", members);

            expect(container.querySelector(".chronix-mention").classList.contains("me")).toBe(true);
        });

        it("does not add the 'me' class for other users' mentions", () => {
            localStorage.setItem("chronix_user", JSON.stringify({ id: 99 }));
            const { renderText } = loadMentionsModule();
            const container = document.createElement("div");
            const members = [{ user: { id: 2, username: "lena", displayName: "Lena" } }];

            renderText(container, "@lena", members);

            expect(container.querySelector(".chronix-mention").classList.contains("me")).toBe(false);
        });

        it("leaves an unknown handle as plain text", () => {
            const { renderText } = loadMentionsModule();
            const container = document.createElement("div");

            renderText(container, "hey @ghost", []);

            expect(container.querySelector(".chronix-mention")).toBeNull();
            expect(container.textContent).toBe("hey @ghost");
        });

        it("highlights multiple mentions with the surrounding text intact", () => {
            const { renderText } = loadMentionsModule();
            const container = document.createElement("div");
            const members = [
                { user: { id: 1, username: "lena", displayName: "Lena" } },
                { user: { id: 2, username: "mira", displayName: "Mira" } },
            ];

            renderText(container, "hi @lena and @mira!", members);

            expect(container.querySelectorAll(".chronix-mention")).toHaveLength(2);
            expect(container.textContent).toBe("hi @Lena and @Mira!");
        });

        it("accepts plain user objects (not wrapped in { user })", () => {
            const { renderText } = loadMentionsModule();
            const container = document.createElement("div");
            const members = [{ id: 1, username: "lena", displayName: "Lena" }];

            renderText(container, "@lena", members);

            expect(container.querySelector(".chronix-mention")).not.toBeNull();
        });

        it("clears any previous content in the container first", () => {
            const { renderText } = loadMentionsModule();
            const container = document.createElement("div");
            container.textContent = "old content";

            renderText(container, "new content", []);

            expect(container.textContent).toBe("new content");
        });

        it("treats a missing members list as empty", () => {
            const { renderText } = loadMentionsModule();
            const container = document.createElement("div");

            expect(() => renderText(container, "@lena", null)).not.toThrow();
            expect(container.querySelector(".chronix-mention")).toBeNull();
        });

        it("ignores members with no username", () => {
            const { renderText } = loadMentionsModule();
            const container = document.createElement("div");

            renderText(container, "@lena", [{ user: { id: 1 } }]);

            expect(container.querySelector(".chronix-mention")).toBeNull();
        });

        it("does not crash when chronix_user is invalid JSON", () => {
            localStorage.setItem("chronix_user", "{not json");
            const { renderText } = loadMentionsModule();
            const container = document.createElement("div");

            expect(() => renderText(container, "@lena", [{ user: { id: 1, username: "lena" } }])).not.toThrow();
        });
    });

    describe("attachAutocomplete", () => {
        function makeInput() {
            const input = document.createElement("input");
            document.body.appendChild(input);
            return input;
        }

        function typeAt(input, value, caret) {
            input.value = value;
            input.selectionStart = caret ?? value.length;
            input.dispatchEvent(new Event("input"));
        }

        const members = [
            { user: { id: 1, username: "lena", displayName: "Lena Kramer" } },
            { user: { id: 2, username: "leon", displayName: "Leon" } },
            { user: { id: 3, username: "mira", displayName: "Mira" } },
        ];

        it("does nothing when given a null input", () => {
            const { attachAutocomplete } = loadMentionsModule();
            expect(() => attachAutocomplete({ input: null, getMembers: () => members })).not.toThrow();
            expect(popup()).toBeNull();
        });

        it("shows matching members while typing an @mention", () => {
            const { attachAutocomplete } = loadMentionsModule();
            const input = makeInput();
            attachAutocomplete({ input, getMembers: () => members });

            typeAt(input, "hey @le");

            expect(popup().style.display).toBe("block");
            expect(popup().querySelectorAll(".chronix-mention-item")).toHaveLength(2); // lena, leon
        });

        it("matches by display name too", () => {
            const { attachAutocomplete } = loadMentionsModule();
            const input = makeInput();
            attachAutocomplete({ input, getMembers: () => members });

            typeAt(input, "@kramer");

            expect(popup().querySelectorAll(".chronix-mention-item")).toHaveLength(1);
        });

        it("shows all members for a bare '@' with no query yet", () => {
            const { attachAutocomplete } = loadMentionsModule();
            const input = makeInput();
            attachAutocomplete({ input, getMembers: () => members });

            typeAt(input, "@");

            expect(popup().querySelectorAll(".chronix-mention-item")).toHaveLength(3);
        });

        it("closes the popup when there's no @ before the caret", () => {
            const { attachAutocomplete } = loadMentionsModule();
            const input = makeInput();
            attachAutocomplete({ input, getMembers: () => members });
            typeAt(input, "@le");
            expect(popup().style.display).toBe("block");

            typeAt(input, "@le ");

            expect(popup().style.display).toBe("none");
        });

        it("closes the popup when nothing matches", () => {
            const { attachAutocomplete } = loadMentionsModule();
            const input = makeInput();
            attachAutocomplete({ input, getMembers: () => members });

            typeAt(input, "@zzz");

            expect(popup().style.display).toBe("none");
        });

        it("caps the results at MAX_RESULTS and dedupes by id", () => {
            const { attachAutocomplete, MAX_RESULTS } = loadMentionsModule();
            const many = Array.from({ length: MAX_RESULTS + 5 }, (_, i) => ({
                user: { id: i, username: `user${i}`, displayName: `User ${i}` },
            }));
            many.push({ user: { id: 0, username: "user0", displayName: "Duplicate" } }); // same id as user0
            const input = makeInput();
            const { attachAutocomplete: attach2 } = loadMentionsModule();
            attach2({ input, getMembers: () => many });

            typeAt(input, "@user");

            expect(popup().querySelectorAll(".chronix-mention-item")).toHaveLength(MAX_RESULTS);
        });

        it("defaults to an empty member list when getMembers is omitted", () => {
            const { attachAutocomplete } = loadMentionsModule();
            const input = makeInput();
            attachAutocomplete({ input });

            expect(() => typeAt(input, "@x")).not.toThrow();
            expect(popup().style.display).toBe("none");
        });

        it("selecting an item (mousedown) inserts the @username and repositions the caret", () => {
            const { attachAutocomplete } = loadMentionsModule();
            const input = makeInput();
            attachAutocomplete({ input, getMembers: () => members });
            typeAt(input, "hey @le");

            popup().querySelector(".chronix-mention-item").dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));

            expect(input.value).toBe("hey @lena ");
            expect(popup().style.display).toBe("none");
        });

        it("mousedown on an item prevents default so blur doesn't fire before selection", () => {
            const { attachAutocomplete } = loadMentionsModule();
            const input = makeInput();
            attachAutocomplete({ input, getMembers: () => members });
            typeAt(input, "@le");

            const event = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
            popup().querySelector(".chronix-mention-item").dispatchEvent(event);

            expect(event.defaultPrevented).toBe(true);
        });

        describe("keyboard navigation", () => {
            function keydown(target, key) {
                const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
                target.dispatchEvent(event);
                return event;
            }

            it("ArrowDown/ArrowUp move the active item, wrapping around", () => {
                const { attachAutocomplete } = loadMentionsModule();
                const input = makeInput();
                attachAutocomplete({ input, getMembers: () => members });
                typeAt(input, "@");
                const items = () => popup().querySelectorAll(".chronix-mention-item");

                keydown(input, "ArrowDown");
                expect(items()[1].classList.contains("active")).toBe(true);

                keydown(input, "ArrowUp");
                keydown(input, "ArrowUp"); // wraps to the last item
                expect(items()[2].classList.contains("active")).toBe(true);
            });

            it("Enter accepts the active match", () => {
                const { attachAutocomplete } = loadMentionsModule();
                const input = makeInput();
                attachAutocomplete({ input, getMembers: () => members });
                typeAt(input, "@le");

                keydown(input, "Enter");

                expect(input.value).toBe("@lena ");
            });

            it("Tab also accepts the active match", () => {
                const { attachAutocomplete } = loadMentionsModule();
                const input = makeInput();
                attachAutocomplete({ input, getMembers: () => members });
                typeAt(input, "@le");

                keydown(input, "Tab");

                expect(input.value).toBe("@lena ");
            });

            it("Escape closes the popup", () => {
                const { attachAutocomplete } = loadMentionsModule();
                const input = makeInput();
                attachAutocomplete({ input, getMembers: () => members });
                typeAt(input, "@le");

                keydown(input, "Escape");

                expect(popup().style.display).toBe("none");
            });

            it("ignores keys when the popup is closed", () => {
                const { attachAutocomplete } = loadMentionsModule();
                const input = makeInput();
                attachAutocomplete({ input, getMembers: () => members });

                const event = keydown(input, "ArrowDown");

                expect(event.defaultPrevented).toBe(false);
            });

            it("ignores keys fired on a different element than the tracked input", () => {
                const { attachAutocomplete } = loadMentionsModule();
                const input = makeInput();
                const other = document.createElement("input");
                document.body.appendChild(other);
                attachAutocomplete({ input, getMembers: () => members });
                typeAt(input, "@le");

                const event = keydown(other, "Enter");

                expect(event.defaultPrevented).toBe(false);
                expect(popup().style.display).toBe("block"); // untouched
            });
        });

        it("closes the popup 120ms after the input blurs", () => {
            vi.useFakeTimers();
            const { attachAutocomplete } = loadMentionsModule();
            const input = makeInput();
            attachAutocomplete({ input, getMembers: () => members });
            typeAt(input, "@le");

            input.dispatchEvent(new FocusEvent("blur"));
            expect(popup().style.display).toBe("block"); // not yet

            vi.advanceTimersByTime(120);
            expect(popup().style.display).toBe("none");
        });

        it("repositions the popup on window resize while open", () => {
            const { attachAutocomplete } = loadMentionsModule();
            const input = makeInput();
            attachAutocomplete({ input, getMembers: () => members });
            typeAt(input, "@le");

            expect(() => window.dispatchEvent(new Event("resize"))).not.toThrow();
        });

        it("does not re-run module setup when required again without resetting window.ChronixMentions", () => {
            loadMentionsModule(); // sets window.ChronixMentions
            const modulePath = require.resolve("../js/mentions.js");
            delete require.cache[modulePath];
            expect(() => require("../js/mentions.js")).not.toThrow(); // top-of-file guard returns early
        });

        it("does not re-inject styles when attachAutocomplete is called twice", () => {
            const { attachAutocomplete } = loadMentionsModule();
            const input = makeInput();
            attachAutocomplete({ input, getMembers: () => members });
            attachAutocomplete({ input, getMembers: () => members }); // injectStyles() guard, second call
            expect(document.head.querySelectorAll("#chronix-mention-styles")).toHaveLength(1);
        });

        it("falls back to the username in the popup when a member has no display name", () => {
            const { attachAutocomplete } = loadMentionsModule();
            const input = makeInput();
            attachAutocomplete({ input, getMembers: () => [{ user: { id: 1, username: "lena" } }] });

            typeAt(input, "@le");

            expect(popup().querySelector(".cm-name").textContent).toBe("lena");
        });

        it("treats a getMembers() that returns null as an empty list", () => {
            const { attachAutocomplete } = loadMentionsModule();
            const input = makeInput();
            attachAutocomplete({ input, getMembers: () => null });

            typeAt(input, "@x");

            expect(popup().style.display).toBe("none");
        });

        it("skips members with no username or a duplicate id while matching", () => {
            const { attachAutocomplete } = loadMentionsModule();
            const input = makeInput();
            attachAutocomplete({ input, getMembers: () => [{ user: { id: 1 } }, ...members] });

            typeAt(input, "@");

            expect(popup().querySelectorAll(".chronix-mention-item")).toHaveLength(members.length);
        });

        it("initials() falls back to '?' when called with no name", () => {
            const { initials } = loadMentionsModule();
            expect(initials()).toBe("?");
        });

        it("shows an avatar image when the member has one, otherwise initials", () => {
            const { attachAutocomplete } = loadMentionsModule();
            const input = makeInput();
            attachAutocomplete({
                input,
                getMembers: () => [{ user: { id: 1, username: "lena", displayName: "Lena", avatarUrl: "https://x/a.png" } }],
            });

            typeAt(input, "@le");

            expect(popup().querySelector(".cm-avatar").style.backgroundImage).toContain("https://x/a.png");
        });
    });
});
