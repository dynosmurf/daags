import { format, startOfWeek, addDays } from 'date-fns'

export function setTime(date: Date, time: string) {
  if (!time) {
    return date
  }
  const [hours, minutes] = time.split(':')
  date = new Date(date)
  date.setHours(Number(hours), Number(minutes), 0, 0)
  return date
}

export function getTime(date: Date) {
  return format(date, 'HH:mm:ss')
}

export const getCurrentMonth = () => {
  const d = new Date()
  return new CalMonth(d.getFullYear(), d.getMonth() + 1)
}
export const monthNames = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December'
]

export const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

export interface ICalMonth {
  year: number
  month: number
  getNext(): ICalMonth
  getPrev(): ICalMonth
}

export interface ICalDate {
  year: number
  month: number
  date: number
}

export class CalDate implements ICalDate {
  year: number
  month: number
  date: number
  constructor(year: number, month: number, date: number) {
    this.year = year
    this.month = month
    this.date = date
  }
}

export function datesMatch(a: ICalDate | null, b: ICalDate | null) {
  if (a !== null && b !== null) {
    return a.year === b.year && a.month === b.month && a.date === b.date
  }
  return false
}

export class CalMonth implements ICalMonth {
  year: number
  month: number

  constructor(year: number, month: number) {
    this.year = year
    this.month = month
  }

  public getFirstDay() {
    return new CalDate(this.year, this.month, 1)
  }

  public getNext() {
    if (this.month === 12) {
      return new CalMonth(this.year + 1, 1)
    } else {
      return new CalMonth(this.year, this.month + 1)
    }
  }

  public getPrev() {
    if (this.month === 1) {
      return new CalMonth(this.year - 1, 12)
    } else {
      return new CalMonth(this.year, this.month - 1)
    }
  }
}

export function getDaysInMonth(month: ICalMonth) {
  const calendarDays: ICalDate[][] = []

  // date of sunday of first week of month, may be in previous month
  const date = new Date(month.year, month.month - 1, 1)
  const firstDay = startOfWeek(date, { weekStartsOn: 0 })

  let currentDay = firstDay
  let j = 0
  while (currentDay.getMonth() === date.getMonth() || j < 7) {
    const currentWeek = []
    for (let i = 0; i < 7; i++) {
      currentWeek.push({
        year: currentDay.getFullYear(),
        month: currentDay.getMonth() + 1,
        date: currentDay.getDate()
      })
      currentDay = addDays(currentDay, 1)
      j++
    }
    calendarDays.push(currentWeek)
  }
  return calendarDays
}

export function parseMonth(value: string | null) {
  const parts = value?.match(/^([1-9]\d{3})-(\d{1,2})$/)
  if (!parts || +parts[2] < 1 || +parts[2] > 12) {
    return null
  }
  return new CalMonth(+parts[1], +parts[2])
}

export function parseDay(value: string | null): ICalDate | null {
  const parts = value?.match(/^(.+)-(\d{1,2})$/)
  const month = parts && parseMonth(parts[1])
  if (!month || !parts) {
    return null
  }
  const date = Number(parts[2])
  if (date < 1 || date > new Date(month.year, month.month, 0).getDate()) {
    return null
  }
  return { year: month.year, month: month.month, date }
}
