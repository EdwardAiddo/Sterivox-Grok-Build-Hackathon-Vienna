import gsap from 'gsap'
import { useGSAP } from '@gsap/react'
import { CustomEase } from 'gsap/CustomEase'

gsap.registerPlugin(useGSAP, CustomEase)

if (!CustomEase.get('sterivox')) {
  CustomEase.create('sterivox', '0.22, 1, 0.36, 1')
}

export { gsap, useGSAP }
