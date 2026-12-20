import { describe, it, expect, vi } from 'vitest'
import { createScrollLockController, ScrollLockTarget } from '../scrollLock'

const createMockTarget = (initialScrollY = 0) => {
  const scrollTo = vi.fn()
  const htmlStyle = { overflow: '' } as CSSStyleDeclaration
  const bodyStyle = {
    position: '',
    top: '',
    left: '',
    right: '',
    width: '',
    overflow: '',
    overscrollBehavior: '',
  } as CSSStyleDeclaration

  const target: ScrollLockTarget = {
    scrollY: initialScrollY,
    scrollTo,
    htmlStyle,
    bodyStyle,
  }

  return { target, scrollTo, htmlStyle, bodyStyle }
}

describe('createScrollLockController', () => {
  it('locks body at negative scrollY and restores original styles and scroll position', () => {
    const mock = createMockTarget(420)
    mock.bodyStyle.position = 'relative'
    mock.htmlStyle.overflow = 'auto'
    const controller = createScrollLockController(() => mock.target)

    const release = controller.acquire()
    expect(controller.getCount()).toBe(1)
    expect(mock.htmlStyle.overflow).toBe('hidden')
    expect(mock.bodyStyle.position).toBe('fixed')
    expect(mock.bodyStyle.top).toBe('-420px')
    expect(mock.bodyStyle.width).toBe('100%')
    expect(mock.bodyStyle.overscrollBehavior).toBe('none')

    release()
    expect(controller.getCount()).toBe(0)
    expect(mock.htmlStyle.overflow).toBe('auto')
    expect(mock.bodyStyle.position).toBe('relative')
    expect(mock.bodyStyle.top).toBe('')
    expect(mock.scrollTo).toHaveBeenCalledWith(0, 420)
  })

  it('reference-counts nested locks and ignores duplicate releases', () => {
    const mock = createMockTarget(180)
    const controller = createScrollLockController(() => mock.target)

    const releaseDrawer = controller.acquire()
    const releaseModal = controller.acquire()
    expect(controller.getCount()).toBe(2)

    releaseModal()
    releaseModal() // duplicate release must be ignored
    expect(controller.getCount()).toBe(1)
    expect(mock.bodyStyle.position).toBe('fixed')
    expect(mock.scrollTo).not.toHaveBeenCalled()

    releaseDrawer()
    expect(controller.getCount()).toBe(0)
    expect(mock.bodyStyle.position).toBe('')
    expect(mock.scrollTo).toHaveBeenCalledWith(0, 180)
  })
})
