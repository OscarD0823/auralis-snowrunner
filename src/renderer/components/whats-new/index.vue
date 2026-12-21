<template>
  <Modal
    v-model:open="isOpen"
    :title="`${texts.whatsNewTitle} ${appConstants.VERSION}`"
  >
    <div class="container">
      <VersionInfo :changes="info" />
    </div>

    <template #footer>
      <Button
        key="submit"
        type="primary"
        @click="isOpen = false"
      >
        Ok
      </Button>
    </template>
  </Modal>
</template>

<script lang='ts' setup>
import { LocalizationStrings } from '@localization'
import { di } from '@utilities/di/container'
import { APP_CONSTANTS_TOKEN, CONFIG_TOKEN } from '@utilities/di/renderer/tokens'
import { Button, Modal } from 'ant-design-vue'
import { computed } from 'vue'
import { WHATS_NEW_LOCALIZATION as texts } from './localization'
import VersionInfo from './version-info.vue'

const config = di.resolve(CONFIG_TOKEN)
const appConstants = di.resolve(APP_CONSTANTS_TOKEN)

/** Открыто ли модальное окно. */
const isOpen = defineModel<boolean>({ required: true })
const info = computed(() => new LocalizationStrings<string[]>()
	.es([
		'Herramientas entre el seguimiento de la misión y el freno de mano',
		'Teletransporte a puntos guardados en la ruta del mapa actual',
		'Enderezado del camión desde Partida en vivo o con Ctrl + Inicio'
	])
	.ru([
		'Меню инструментов между целями задания и ручным тормозом',
		'Телепортация к сохранённым точкам маршрута на текущей карте',
		'Возврат грузовика на колёса из панели сессии или по Ctrl + Home'
	])
	.en([
		'Tools menu between the mission tracker and handbrake',
		'Teleport to saved route points on the current map',
		'Right the truck from the live session panel or with Ctrl + Home'
	])
	.de([
		'Werkzeugmenü zwischen Missionszielen und Handbremse',
		'Teleport zu gespeicherten Wegpunkten auf der aktuellen Karte',
		'Lkw über das Spielmenü oder mit Strg + Pos1 aufrichten'
	])
	.ch([
		'工具菜单位于任务追踪与手刹之间',
		'传送到当前地图上已保存的路线点',
		'通过实时游戏面板或 Ctrl + Home 扶正卡车'
	])
	.get(config)
)
</script>

<style lang='scss' scoped>
.container {
	overflow: auto;
	background-color: white;
}
</style>
