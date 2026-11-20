//
// For guidance on how to create routes see:
// https://prototype-kit.service.gov.uk/docs/create-routes
//

const govukPrototypeKit = require('govuk-prototype-kit')
const router = govukPrototypeKit.requests.setupRouter()

router.use((req, res, next) => {
	if (req.secure) {
		req.session.cookie.sameSite = 'none'
		req.session.cookie.secure = true
		req.session.cookie.partitioned = true
	}
	next()
})

// Add your routes here
const express = require('express')
const v1Router = express.Router()
const v2Router = express.Router()
require('./routes/v1')(v1Router)
require('./routes/v2')(v2Router)
router.use((req, res, next) => {
	if (/^\/v2(?:\/|$)/.test(req.path)) return v2Router(req, res, next)
	return v1Router(req, res, next)
})

router.get('/toggle-theme', (req, res) => {
	const currentTheme = req.session.data.theme || 'CCS'
	req.session.data.theme = currentTheme === 'CCS' ? 'GOVUK' : 'CCS'

	res.redirect(req.get('referer') || '/')
})
