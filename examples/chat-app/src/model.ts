export const people = [
  { id: 'alex', name: 'Alex Morgan', color: '#26625f', online: true },
  { id: 'maya', name: 'Maya Chen', color: '#ab562a', online: true },
  { id: 'leo', name: 'Leo Brooks', color: '#3861a2', online: true },
  { id: 'jules', name: 'Jules Park', color: '#7651ab', online: false },
  { id: 'nina', name: 'Nina Patel', color: '#af4161', online: true },
  { id: 'sam', name: 'Sam Rivera', color: '#287060', online: false },
  { id: 'ira', name: 'Ira Bennett', color: '#8c5425', online: false },
  { id: 'bea', name: 'Bea Kim', color: '#9f3659', online: true }
]

export function person(id: string) {
  return people.find((p) => p.id === id)!
}

export interface Message {
  id: string
  author: string
  at: number
  text: string
  image?: 'poster' | File
  replyTo?: string
  reactions?: Record<string, string[]>
  savedBy?: string[]
}

export interface Chat {
  id: string
  title?: string
  members: string[]
  messages: Message[]
  created: number
  // Store the number of messages read, so identical timestamps are harmless.
  read: Record<string, number>
}

export interface Workspace {
  version: number
  chats: Chat[]
}

// Storage edits always work on a fresh read. Only seal the committed result.
// Files are immutable browser objects and keep their native type.
export function freezeWorkspace(workspace: Workspace) {
  for (const chat of workspace.chats) {
    for (const message of chat.messages) {
      if (message.savedBy) {
        Object.freeze(message.savedBy)
      }
      if (message.reactions) {
        Object.values(message.reactions).forEach(Object.freeze)
        Object.freeze(message.reactions)
      }
      Object.freeze(message)
    }
    Object.freeze(chat.members)
    Object.freeze(chat.messages)
    Object.freeze(chat.read)
    Object.freeze(chat)
  }
  Object.freeze(workspace.chats)
  return Object.freeze(workspace)
}

export function peer(chat: Chat, viewer: string) {
  return person(chat.members.find((id) => id !== viewer)!)
}

export function title(chat: Chat, viewer: string) {
  return chat.title ?? peer(chat, viewer).name
}

export function preview(message: Message) {
  return message.text || (message.image ? 'Photo' : '')
}

export function unread(chat: Chat, viewer: string) {
  return chat.messages
    .slice(chat.read[viewer] ?? 0)
    .filter((m) => m.author !== viewer).length
}

export function lastActivity(chat: Chat) {
  return chat.messages.at(-1)?.at ?? chat.created
}

export function toggle(list: string[] = [], id: string) {
  return list.includes(id)
    ? list.filter((entry) => entry !== id)
    : [...list, id]
}

// A phone reaching the local dev server over HTTP may lack randomUUID.
export function newId() {
  return (
    crypto.randomUUID?.() ??
    crypto.getRandomValues(new Uint32Array(4)).join('-')
  )
}

export function newChat(
  chats: Chat[],
  viewer: string,
  members: string[],
  name: string
) {
  const ids = [...new Set(members)].filter((id) => id !== viewer && person(id))
  if (!ids.length || (ids.length > 1 && !name.trim())) {
    throw new Error('Choose a contact or name the group')
  }
  if (ids.length === 1) {
    const direct = chats.find(
      (chat) =>
        chat.members.length === 2 &&
        chat.members.includes(viewer) &&
        chat.members.includes(ids[0])
    )
    if (direct) {
      return direct
    }
  }
  const chat: Chat = {
    id: newId(),
    title: ids.length > 1 ? name.trim() : undefined,
    members: [viewer, ...ids],
    created: Date.now(),
    messages: [],
    read: {}
  }
  chats.push(chat)
  return chat
}

export function seed(now = Date.now()): Workspace {
  const ago = (minutes: number) => now - minutes * 60_000
  function room(
    id: string,
    title: string | undefined,
    guests: string[],
    messages: [string, number, string, Partial<Message>?][],
    unseen = 0
  ): Chat {
    const members = ['alex', ...guests]
    return {
      id,
      title,
      members,
      created: ago(messages[0][1]),
      messages: messages.map(([author, minutes, text, extras], i) => ({
        id: id + '-' + i,
        author,
        at: ago(minutes),
        text,
        ...extras
      })),
      read: Object.fromEntries(
        members.map((member) => [
          member,
          messages.length - (member === 'alex' ? unseen : 0)
        ])
      )
    }
  }

  return {
    version: 0,
    chats: [
      room(
        'weekend',
        'Weekend Crew',
        ['maya', 'leo', 'jules'],
        [
          ['leo', 1510, 'Trail crew, are we still on for Saturday?'],
          ['alex', 1506, 'Absolutely. I just booked the campsite!'],
          ['maya', 41, 'I finished the artwork for our camping trip! 🏕️'],
          [
            'maya',
            40,
            '',
            {
              image: 'poster',
              reactions: { '❤️': ['alex', 'jules'], '🔥': ['leo'] },
              savedBy: ['alex']
            }
          ],
          ['alex', 32, 'Love this! Can we print a few for the cabin?'],
          ['leo', 17, 'I’ll print three at the studio tomorrow.'],
          ['alex', 4, 'I’ll bring the frames 🙌'],
          ['jules', 2, 'Can’t wait for Saturday!']
        ]
      ),
      room(
        'nina',
        undefined,
        ['nina'],
        [
          ['alex', 1460, 'Do you still have the photos from Sunday?'],
          ['nina', 24, 'Just got the film back!'],
          ['nina', 18, 'Wait until you see the sunset shots 📸']
        ],
        2
      ),
      room(
        'studio',
        'Design Studio',
        ['nina', 'sam', 'bea'],
        [
          ['sam', 130, 'The first set of icons is ready for review.'],
          ['alex', 123, 'Nice. I’ll check the small sizes.'],
          ['bea', 57, 'The new colors look great!']
        ],
        1
      ),
      room(
        'leo',
        undefined,
        ['leo'],
        [
          ['leo', 255, 'Coffee on Thursday?'],
          ['alex', 240, 'Same place as last time?'],
          ['leo', 185, 'Yep, see you at nine ☕', { savedBy: ['alex'] }]
        ]
      ),
      room(
        'book',
        'Book Club',
        ['maya', 'ira', 'bea'],
        [
          ['ira', 1550, 'My vote is for a mystery this month.'],
          ['maya', 1420, 'How about a short one this time?'],
          ['bea', 1375, 'I have a couple of ideas.']
        ]
      ),
      room(
        'maya',
        undefined,
        ['maya'],
        [
          ['maya', 2020, 'I found a beautiful detour up by the river.'],
          ['alex', 2010, 'Send me the route when you get a chance!']
        ]
      ),
      room(
        'sam',
        undefined,
        ['sam'],
        [
          ['sam', 3120, 'I can drop the keys off after lunch.'],
          ['alex', 3105, 'That works, thank you.']
        ]
      ),
      room(
        'ira',
        undefined,
        ['ira'],
        [
          ['alex', 5120, 'How was the show?'],
          ['ira', 4980, 'Best encore ever.']
        ]
      )
    ]
  }
}
