import type { BirecorderApi } from '../types'
import { GatewayApi } from './client'
import { MockApi } from './mock'

const useMock = import.meta.env.VITE_USE_MOCK !== 'false'

export const api: BirecorderApi = useMock ? new MockApi() : new GatewayApi()
export const isMockMode = useMock
