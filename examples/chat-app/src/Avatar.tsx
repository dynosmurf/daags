import { BookOpen, MessagesSquare, Shapes } from 'lucide-react'
import { peer, person, type Chat } from './model'

// Each illustrated profile has a background, skin tone, hair and shirt color.
const colors: Record<string, string[]> = {
  alex: ['#f2be83', '#bd764d', '#30242a', '#2c635b'],
  maya: ['#ffdcaa', '#f3b17c', '#30232b', '#d76347'],
  leo: ['#c4dafe', '#945039', '#2b2129', '#4c6da8'],
  jules: ['#e6dafa', '#ffbd93', '#493042', '#7e59a3'],
  nina: ['#f6c7cd', '#be764b', '#302534', '#a84059'],
  sam: ['#abdcd0', '#e39963', '#51342a', '#297160'],
  ira: ['#f6e0a0', '#f5bd8d', '#a54b33', '#705543'],
  bea: ['#bfe2f1', '#f2b38b', '#32212b', '#d66768']
}

export function Avatar({
  id,
  presence = false
}: {
  id: string
  presence?: boolean
}) {
  const [background, skin, hair, shirt] = colors[id]
  const long = ['maya', 'nina', 'bea'].includes(id)
  const glasses = ['jules', 'alex', 'bea'].includes(id)
  return (
    <span className="portrait" style={{ background }} aria-hidden="true">
      <svg viewBox="0 0 64 64">
        {long && <path fill={hair} d="M12 55V29C11 2 48-2 51 26L54 55Z" />}
        {id === 'maya' && <circle cx="40" cy="12" r="11" fill={hair} />}
        <path fill={shirt} d="M5 67Q7 47 32 47T59 67" />
        <path fill={skin} d="M26 39V50Q32 57 38 50V39" />
        <rect x="17" y="11" width="30" height="36" rx="15" fill={skin} />
        <path
          fill={skin}
          d="M19 29C12 24 11 36 20 36M45 29C52 24 53 36 44 36"
        />
        {long ? (
          <path
            fill={hair}
            d="M15 37V21Q16 8 31 8Q51 7 49 34Q44 31 40 18Q33 26 20 25L17 38Z"
          />
        ) : id === 'leo' || id === 'ira' ? (
          <path
            fill={hair}
            d="M17 31Q11 27 14 21Q8 15 18 12Q17 5 26 7Q33 0 39 7Q49 4 49 15Q55 18 49 24L47 32L44 22Q39 26 36 21Q30 25 25 22Q20 26 19 22Z"
          />
        ) : (
          <path
            fill={hair}
            d="M16 31Q10 18 19 13Q16 10 19 8Q27 11 35 5Q51 6 49 21L47 31L43 21Q22 27 21 20L18 31Z"
          />
        )}
        {(id === 'sam' || id === 'alex') && (
          <path
            fill={hair}
            d="M17 30Q22 44 27 37Q32 35 37 37Q42 43 47 30Q46 48 32 48Q18 48 17 30Z"
          />
        )}
        <g fill="#302328">
          <circle cx="25" cy="30" r="1.7" />
          <circle cx="39" cy="30" r="1.7" />
        </g>
        {glasses && (
          <g stroke={hair} strokeWidth="1.8" fill="none">
            <circle cx="25" cy="30" r="5.8" />
            <circle cx="39" cy="30" r="5.8" />
            <path d="M31 30h2" />
          </g>
        )}
        <path
          d="M28 38Q32 42 36 38"
          stroke="#fff6e5"
          strokeWidth="2"
          fill="none"
          strokeLinecap="round"
        />
      </svg>
      {presence && person(id).online && <span className="presence" />}
    </span>
  )
}

export function ChatAvatar({ chat, viewer }: { chat: Chat; viewer: string }) {
  if (!chat.title) {
    return <Avatar id={peer(chat, viewer).id} presence />
  }
  if (chat.id === 'weekend') {
    return (
      <span className="portrait" aria-hidden="true">
        <svg viewBox="0 0 64 64">
          <path fill="#ffdc9a" d="M0 0h64v64H0z" />
          <circle cx="41" cy="22" r="13" fill="#f47c49" />
          <path fill="#54948a" d="m0 41 17-16 11 11 12-5 24 11v22H0" />
          <path fill="#225956" d="m5 55 27-35 29 34v10H5" />
          <path fill="#fff5d4" d="m21 34 11-14 12 14-9-4-2 5-4-6z" />
          <path fill="#103c39" d="M0 39 21 50 54 38 64 31v33H0" />
        </svg>
      </span>
    )
  }
  const groupIcon = chat.id === 'book' ? BookOpen : MessagesSquare
  const Icon = chat.id === 'studio' ? Shapes : groupIcon
  return (
    <span
      className={
        'portrait group-badge ' + (chat.id === 'studio' ? 'studio' : '')
      }
      aria-hidden="true"
    >
      <Icon size="51%" />
    </span>
  )
}
