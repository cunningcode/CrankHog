import type { BikeLook } from '@core/wardrobe'
import { SHOP_RIGS as FIRST, type ShopRig } from './shop-bikes'
import { MORE_SHOP_RIGS } from './shop-bikes-more'
import { MOUNT_RIGS } from './shop-mounts'

// Every Hogbucks shop bike the rig seats the rider on its own way: the first shelf (shop-bikes.ts), the second
// (shop-bikes-more.ts: the office chair, the mower, the hoverboard, the bathtub, the rickshaw) and the mounts
// (shop-mounts.ts: the horse and the war hog). The gold-plated and rocket bikes are road bikes the rig builds itself.
export const SHOP_RIGS: Readonly<Partial<Record<BikeLook['frame'], ShopRig>>> = { ...FIRST, ...MORE_SHOP_RIGS, ...MOUNT_RIGS }
