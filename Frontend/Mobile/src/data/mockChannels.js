// Ported from Frontend/Windows/app/js/renderer.js. The Windows client still
// renders channel chat from this same hardcoded mock data (only servers,
// members and DMs are wired to the real backend so far).
export const channelInfo = {
    general: { subtitle: "This is the central place for everything important." },
    announcements: { subtitle: "Important news about the server." },
    projects: { subtitle: "Everything about ongoing projects." },
    design: { subtitle: "Design ideas and feedback." },
    feedback: { subtitle: "Tell us what we can do better." },
    support: { subtitle: "We help each other out here." },
};

export const mockChannels = {
    general: [
        {
            author: "Chronix Bot",
            bot: true,
            color: 1,
            time: "09:15",
            dateLabel: "Tuesday, May 14, 2024",
            text: "Welcome to our server! 👋\nGlad to have you here. Please read our #rules and feel free to introduce yourself in #introductions.",
        },
        {
            author: "Lena",
            color: 2,
            time: "09:32",
            text: "Hi everyone! I'm new here 🙂",
        },
        {
            author: "MaxMustermann",
            color: 1,
            time: "09:34",
            text: "Welcome @Lena! Have fun in the community!",
        },
        {
            author: "DevJonas",
            color: 3,
            time: "09:40",
            text: "Feel free to reach out if you have any questions!",
            code: {
                lang: "JS",
                lines: [
                    "function greet(name) {",
                    "    return `Hello ${name}!`;",
                    "}",
                    "",
                    "console.log(greet('Community'));",
                ],
            },
            reactions: [{ emoji: "❤", count: 12 }],
        },
        {
            author: "Lena",
            color: 2,
            time: "09:42",
            text: "Thanks! Looking forward to chatting here :)",
            reactions: [{ emoji: "❤", count: 5 }],
        },
    ],
    announcements: [
        { author: "Chronix Bot", bot: true, color: 1, time: "08:00", text: "Today from 6 PM: Community update." },
    ],
    projects: [
        { author: "DevJonas", color: 3, time: "10:12", text: "New project board is live." },
    ],
    design: [],
    feedback: [],
    support: [],
};

export const mockChannelList = Object.keys(mockChannels);
