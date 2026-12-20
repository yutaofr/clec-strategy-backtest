interface ScrollLockSnapshot {
  scrollY: number
  htmlOverflow: string
  bodyPosition: string
  bodyTop: string
  bodyLeft: string
  bodyRight: string
  bodyWidth: string
  bodyOverflow: string
  bodyOverscrollBehavior: string
}

export interface ScrollLockTarget {
  scrollY: number
  scrollTo: (x: number, y: number) => void
  htmlStyle: CSSStyleDeclaration
  bodyStyle: CSSStyleDeclaration
}

export interface ScrollLockController {
  acquire: () => () => void
  getCount: () => number
  reset: () => void
}

const getDefaultTarget = (): ScrollLockTarget | null => {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return null
  }
  return {
    scrollY: window.scrollY || window.pageYOffset || 0,
    scrollTo: (x: number, y: number) => window.scrollTo(x, y),
    htmlStyle: document.documentElement.style,
    bodyStyle: document.body.style,
  }
}

export const createScrollLockController = (
  resolveTarget: () => ScrollLockTarget | null = getDefaultTarget,
): ScrollLockController => {
  let lockCount = 0
  let snapshot: ScrollLockSnapshot | null = null
  let lockedTarget: ScrollLockTarget | null = null

  const applyLock = (target: ScrollLockTarget): void => {
    snapshot = {
      scrollY: target.scrollY,
      htmlOverflow: target.htmlStyle.overflow,
      bodyPosition: target.bodyStyle.position,
      bodyTop: target.bodyStyle.top,
      bodyLeft: target.bodyStyle.left,
      bodyRight: target.bodyStyle.right,
      bodyWidth: target.bodyStyle.width,
      bodyOverflow: target.bodyStyle.overflow,
      bodyOverscrollBehavior: target.bodyStyle.overscrollBehavior,
    }
    lockedTarget = target

    target.htmlStyle.overflow = 'hidden'
    target.bodyStyle.position = 'fixed'
    target.bodyStyle.top = `-${snapshot.scrollY}px`
    target.bodyStyle.left = '0'
    target.bodyStyle.right = '0'
    target.bodyStyle.width = '100%'
    target.bodyStyle.overflow = 'hidden'
    target.bodyStyle.overscrollBehavior = 'none'
  }

  const restoreLock = (): void => {
    if (!snapshot || !lockedTarget) return

    const prev = snapshot
    const target = lockedTarget
    snapshot = null
    lockedTarget = null

    target.htmlStyle.overflow = prev.htmlOverflow
    target.bodyStyle.position = prev.bodyPosition
    target.bodyStyle.top = prev.bodyTop
    target.bodyStyle.left = prev.bodyLeft
    target.bodyStyle.right = prev.bodyRight
    target.bodyStyle.width = prev.bodyWidth
    target.bodyStyle.overflow = prev.bodyOverflow
    target.bodyStyle.overscrollBehavior = prev.bodyOverscrollBehavior
    target.scrollTo(0, prev.scrollY)
  }

  const acquire = (): (() => void) => {
    let released = false
    if (lockCount === 0) {
      const target = resolveTarget()
      if (!target) {
        return () => undefined
      }
      applyLock(target)
    }
    lockCount += 1

    return () => {
      if (released) return
      released = true
      lockCount = Math.max(0, lockCount - 1)
      if (lockCount === 0) {
        restoreLock()
      }
    }
  }

  return {
    acquire,
    getCount: () => lockCount,
    reset: () => {
      lockCount = 0
      restoreLock()
    },
  }
}

const defaultScrollLockController = createScrollLockController()

export const acquireBodyScrollLock = (): (() => void) => defaultScrollLockController.acquire()
